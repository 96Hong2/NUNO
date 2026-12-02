import type { GarmentEdits, GarmentMedia, PreparedPhoto, RenderedGarment } from "@nuno/wardrobe";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import GarmentVision from "../../modules/garment-vision";

/** 올리기용으로 다시 구울 때 긴 변 상한. 기술 검토의 옷 원본 기준과 같다 */
const UPLOAD_MAX_SIDE = 2048;
/** 카드 그림의 긴 변. 웹 어댑터와 같다 */
const THUMB_SIDE = 400;
/** 손보던 옷의 원본과 누끼를 두는 앱 문서 폴더. `garment-drafts/<초안 ID>/` */
const DRAFTS = "garment-drafts";

const startsWith = (bytes: Uint8Array, head: readonly number[]) =>
  bytes.length >= head.length && head.every((b, i) => bytes[i] === b);

/** 투명한 배경을 가질 수 있는 그림(PNG, 견본 옷 WebP)인지. 이런 그림은 PNG 로 굽는다 */
const mayBeTransparent = (bytes: Uint8Array) =>
  startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) ||
  (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP");

/** 앱 캐시 폴더의 파일을 지운다. 사진 고르기 사본과 다 쓴 미리보기가 여기 있다. 사진 앱의 원래 사진은 건드리지 않는다 */
function deleteCached(uri: string): void {
  if (!uri.startsWith(Paths.cache.uri)) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}

/**
 * 자르기와 돌리기만 구운 그림. 붓 자국은 아직 굽지 않는다(editable 이 false 라 화면이 붓을 받지 않는다).
 * 사람이 든 사진은 자르기로 얼굴을 뺀 뒤에만 넘어오므로, 저장한 그림에 얼굴이 남지 않게 자르기는 꼭 굽는다.
 */
async function bake(photo: PreparedPhoto, edits: GarmentEdits): Promise<RenderedGarment> {
  const { crop, rotation } = edits;
  const whole = crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;
  if (whole && rotation === 0) {
    return {
      cutoutUri: photo.cutoutUri,
      aspect: photo.width / Math.max(1, photo.height),
      pixels: new Uint8ClampedArray(0),
    };
  }
  const context = ImageManipulator.manipulate(photo.cutoutUri);
  if (!whole) {
    const originX = Math.round(crop.x * photo.width);
    const originY = Math.round(crop.y * photo.height);
    context.crop({
      originX,
      originY,
      width: Math.max(1, Math.min(photo.width - originX, Math.round(crop.width * photo.width))),
      height: Math.max(1, Math.min(photo.height - originY, Math.round(crop.height * photo.height))),
    });
  }
  if (rotation !== 0) context.rotate(rotation);
  const image = await context.renderAsync();
  try {
    const saved = await image.saveAsync({ format: SaveFormat.PNG });
    return {
      cutoutUri: saved.uri,
      aspect: saved.width / Math.max(1, saved.height),
      pixels: new Uint8ClampedArray(0),
    };
  } finally {
    image.release();
    context.release();
  }
}

/** 그림을 PNG 로 다시 구워 target 에 쓴다. maxSide 를 주면 긴 변을 그만큼으로 줄인다 */
async function writePng(from: string, target: File, maxSide?: number): Promise<void> {
  const context = ImageManipulator.manipulate(
    from,
    maxSide ? { maxWidth: maxSide, maxHeight: maxSide } : undefined,
  );
  const image = await context.renderAsync();
  let saved: File | null = null;
  try {
    saved = new File((await image.saveAsync({ format: SaveFormat.PNG })).uri);
    if (target.exists) target.delete();
    await saved.copy(target);
  } finally {
    image.release();
    context.release();
    if (saved?.exists) saved.delete();
  }
}

/** 옷 폴더에 누끼 PNG 와 긴 변 400 카드 그림 PNG 를 쓴다. 원본 칸에는 누끼 경로를 적는다 */
async function writeGarmentFiles(id: string, imageUri: string) {
  const directory = new Directory(Paths.document, "garments", id);
  directory.create({ intermediates: true, idempotent: true });
  await writePng(imageUri, new File(directory, "cutout.png"));
  await writePng(imageUri, new File(directory, "thumb.png"), THUMB_SIDE);
  const cutoutPath = `garments/${id}/cutout.png`;
  return { originalPath: cutoutPath, cutoutPath, thumbPath: `garments/${id}/thumb.png` };
}

/**
 * 아이폰 옷 그림 어댑터.
 * - prepare 는 네이티브 모듈 garment-vision 이 사진을 바로 세워 긴 변 1024 PNG 로 다시 쓰고(위치 정보가 빠진다),
 *   Apple Vision 으로 배경을 지우고 얼굴을 찾는다. 결과는 앱 문서 폴더 `garment-drafts/<초안 ID>/` 에 둔다.
 * - 옷 폴더 `garments/<옷 ID>/` 에는 PNG 누끼와 카드 그림만 쓴다. 원본 사진은 옷 폴더에 두지 않는다.
 */
export const garmentMedia: GarmentMedia = {
  editable: false,

  async prepare(photoUri, draftId) {
    const folder = `${DRAFTS}/${draftId}`;
    try {
      const result = await GarmentVision.prepare(
        photoUri,
        new Directory(Paths.document, DRAFTS, draftId).uri,
      );
      return {
        originalUri: result.originalUri,
        cutoutUri: result.cutoutUri,
        originalPath: `${folder}/original.png`,
        cutoutPath: `${folder}/${result.cutoutSource === "vision" ? "cutout.png" : "original.png"}`,
        cutoutSource: result.cutoutSource,
        face: result.face,
        hadPerson: result.face !== null,
        width: result.width,
        height: result.height,
      };
    } finally {
      // 사진 고르기가 앱 캐시에 둔 사본은 다시 쓴 원본이 생겼거나 읽지 못한 사진이라 남길 까닭이 없다.
      deleteCached(photoUri);
    }
  },

  render: bake,
  renderPreview: bake,

  store(id, _photo, rendered) {
    return writeGarmentFiles(id, rendered.cutoutUri);
  },

  storeImage(id, imageUri) {
    // 설치 파일 기본 제공 옷 그림(WebP)도 PNG 로 다시 굽는다.
    return writeGarmentFiles(id, imageUri);
  },

  release(uri) {
    // 미리보기와 구운 그림은 앱 캐시 폴더에 있다. 초안 폴더의 원본과 누끼는 discardOriginal 이 지운다.
    deleteCached(uri);
  },

  discardOriginal(photo) {
    const [root, draftId] = photo.originalPath?.split("/") ?? [];
    if (root !== DRAFTS || !draftId) return;
    const directory = new Directory(Paths.document, DRAFTS, draftId);
    if (directory.exists) directory.delete();
  },

  resolve(path) {
    return Promise.resolve(new File(Paths.document, path).uri);
  },

  async readForUpload(path) {
    // 예전 판이 저장한 그림은 고른 사진 그대로라 HEIC 이거나, 위치 정보가 든 JPEG 이거나, 크다.
    // 올릴 그림은 늘 긴 변 2,048 안으로 다시 구워 서버가 받는 꼴로 만들고 메타데이터를 지운다.
    const file = new File(Paths.document, path);
    const head = new Uint8Array(await file.arrayBuffer()).slice(0, 12);
    const context = ImageManipulator.manipulate(file.uri, {
      maxWidth: UPLOAD_MAX_SIDE,
      maxHeight: UPLOAD_MAX_SIDE,
    });
    let image: Awaited<ReturnType<typeof context.renderAsync>> | null = null;
    let output: File | null = null;
    try {
      image = await context.renderAsync();
      const saved = await image.saveAsync(
        mayBeTransparent(head)
          ? { format: SaveFormat.PNG }
          : { format: SaveFormat.JPEG, compress: 0.9 },
      );
      output = new File(saved.uri);
      return new Uint8Array(await output.arrayBuffer());
    } finally {
      image?.release();
      context.release();
      if (output?.exists) output.delete();
    }
  },

  remove(id) {
    const directory = new Directory(Paths.document, "garments", id);
    if (directory.exists) directory.delete();
    return Promise.resolve();
  },

  removeFile(path) {
    const file = new File(Paths.document, path);
    if (file.exists) file.delete();
    return Promise.resolve();
  },

  removeAll() {
    for (const name of ["garments", DRAFTS]) {
      const directory = new Directory(Paths.document, name);
      if (directory.exists) directory.delete();
    }
    return Promise.resolve();
  },
};
