import type { GarmentEdits, GarmentMedia, PreparedPhoto, RenderedGarment } from "@nuno/wardrobe";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import GarmentVision from "../../modules/garment-vision";
import { bakeGarment } from "./garment-bake";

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

/** 구운 그림을 두는 앱 캐시 폴더. release 가 다 쓴 파일을 지운다 */
const BAKED = "garment-edit";
let bakedCount = 0;

function clearBaked(): void {
  const baked = new Directory(Paths.cache, BAKED);
  if (baked.exists) baked.delete();
}

/**
 * 손본 값(붓 자국, 자르기, 돌리기)을 Skia 로 구워 캐시 폴더의 새 이름 PNG 에 쓴다.
 * 같은 주소를 다시 쓰면 화면의 Image 가 새 그림을 다시 읽지 않아, 구울 때마다 이름을 바꾼다.
 * 사람이 든 사진은 자르기와 가리기로 얼굴을 뺀 뒤에만 넘어오므로, 저장한 그림에 얼굴이 남지 않는다.
 */
async function bake(
  photo: PreparedPhoto,
  edits: GarmentEdits,
  options: { trim: boolean },
): Promise<RenderedGarment> {
  const baked = await bakeGarment(photo, edits, options);
  const directory = new Directory(Paths.cache, BAKED);
  directory.create({ intermediates: true, idempotent: true });
  bakedCount += 1;
  const file = new File(directory, `${Date.now()}-${bakedCount}.png`);
  await file.write(baked.png);
  return {
    cutoutUri: file.uri,
    aspect: baked.width / Math.max(1, baked.height),
    pixels: baked.pixels,
  };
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

/** 그림을 긴 변 `UPLOAD_MAX_SIDE` 안으로 다시 구워 바이트로 읽는다. 투명할 수 있는 그림은 PNG, 나머지는 JPEG 다 */
async function encodeForUpload(uri: string): Promise<Uint8Array<ArrayBuffer>> {
  const head = new Uint8Array(await new File(uri).arrayBuffer()).slice(0, 12);
  const context = ImageManipulator.manipulate(uri, {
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
}

/**
 * 아이폰 옷 그림 어댑터.
 * - prepare 는 네이티브 모듈 garment-vision 이 사진을 바로 세워 긴 변 1024 PNG 로 다시 쓰고(위치 정보가 빠진다),
 *   Apple Vision 으로 배경을 지우고 얼굴을 찾는다. 결과는 앱 문서 폴더 `garment-drafts/<초안 ID>/` 에 둔다.
 * - 손본 값(붓 자국, 자르기, 돌리기)은 garment-bake 가 Skia 로 굽는다. 웹 어댑터와 같은 순서다.
 * - 옷 폴더 `garments/<옷 ID>/` 에는 PNG 누끼와 카드 그림만 쓴다. 원본 사진은 옷 폴더에 두지 않는다.
 */
export const garmentMedia: GarmentMedia = {
  editable: true,
  keepsDrafts: true,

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

  render: (photo, edits) => bake(photo, edits, { trim: true }),
  renderPreview: (photo, edits) => bake(photo, edits, { trim: false }),

  store(id, _photo, rendered) {
    return writeGarmentFiles(id, rendered.cutoutUri);
  },

  storeImage(id, imageUri) {
    // 설치 파일 기본 제공 옷 그림(WebP)도 PNG 로 다시 굽는다.
    return writeGarmentFiles(id, imageUri);
  },

  release(uri) {
    // 미리보기와 구운 그림은 앱 캐시 폴더에 있다. 초안 폴더의 원본과 누끼는 removeDraft 가 지운다.
    deleteCached(uri);
  },

  clearPreviews() {
    clearBaked();
    return Promise.resolve();
  },

  removeDraft(draftId) {
    const directory = new Directory(Paths.document, DRAFTS, draftId);
    if (directory.exists) directory.delete();
    return Promise.resolve();
  },

  listFolders() {
    const names = (name: string) => {
      const directory = new Directory(Paths.document, name);
      if (!directory.exists) return [];
      return directory
        .list()
        .filter((entry) => entry instanceof Directory)
        .map((entry) => entry.name.replace(/\/$/, ""));
    };
    return Promise.resolve({ garmentIds: names("garments"), draftIds: names(DRAFTS) });
  },

  resolve(path) {
    return Promise.resolve(new File(Paths.document, path).uri);
  },

  readForUpload(path) {
    // 예전 판이 저장한 그림은 고른 사진 그대로라 HEIC 이거나, 위치 정보가 든 JPEG 이거나, 크다.
    // 올릴 그림은 늘 긴 변 2,048 안으로 다시 구워 서버가 받는 꼴로 만들고 메타데이터를 지운다.
    return encodeForUpload(new File(Paths.document, path).uri);
  },

  readImageForUpload(imageUri) {
    // 설치 파일 기본 제공 옷 그림은 배경이 투명한 WebP 라 PNG 로 굽는다.
    return encodeForUpload(imageUri);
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
    // 손보는 동안 구운 미리보기에도 사진 내용이 남는다. 기기에서 지울 때 함께 지운다.
    clearBaked();
    return Promise.resolve();
  },
};
