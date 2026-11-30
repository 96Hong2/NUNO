import type { GarmentMedia, PreparedPhoto, RenderedGarment } from "@nuno/wardrobe";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Image } from "react-native";

/** 올리기용으로 다시 구울 때 긴 변 상한. 기술 검토의 옷 원본 기준과 같다 */
const UPLOAD_MAX_SIDE = 2048;

const startsWith = (bytes: Uint8Array, head: readonly number[]) =>
  bytes.length >= head.length && head.every((b, i) => bytes[i] === b);

/** 투명한 배경을 가질 수 있는 그림(PNG, 견본 옷 WebP)인지. 이런 그림은 PNG 로 굽는다 */
const mayBeTransparent = (bytes: Uint8Array) =>
  startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) ||
  (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP");

function size(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject);
  });
}

function untouched(photo: PreparedPhoto): Promise<RenderedGarment> {
  return Promise.resolve({
    cutoutUri: photo.cutoutUri,
    aspect: photo.width / Math.max(1, photo.height),
    pixels: new Uint8ClampedArray(0),
  });
}

/**
 * 아이폰 옷 그림 어댑터의 자리. Apple Vision 누끼, 손보기 굽기, 다시 인코딩해 위치 정보 지우기는 Xcode 를 설치한 뒤 붙인다.
 * 그때까지는 고른 사진을 그대로 옷 그림으로 쓰고, 앱 문서 폴더 `garments/<옷 ID>/` 에 복사한다.
 * 원본 사진은 옷 폴더에 따로 두지 않는다. 원본 칸에는 누끼 경로를 적는다.
 * 완성 룩 접수 때 올리는 그림만 서버가 받는 꼴(PNG, JPEG)로 다시 구워 위치 정보를 지운다.
 */
export const garmentMedia: GarmentMedia = {
  editable: false,

  async prepare(photoUri) {
    const { width, height } = await size(photoUri);
    return {
      originalUri: photoUri,
      cutoutUri: photoUri,
      cutoutSource: "none",
      face: null,
      hadPerson: false,
      width,
      height,
    };
  },

  render: untouched,
  renderPreview: untouched,

  async store(id, _photo, rendered) {
    const directory = new Directory(Paths.document, "garments", id);
    directory.create({ intermediates: true, idempotent: true });
    const copy = async (from: string, name: string) => {
      const target = new File(directory, name);
      if (target.exists) target.delete();
      await new File(from).copy(target);
      return `garments/${id}/${name}`;
    };
    const cutoutPath = await copy(rendered.cutoutUri, "cutout.png");
    const thumbPath = await copy(rendered.cutoutUri, "thumb.png");
    return { originalPath: cutoutPath, cutoutPath, thumbPath };
  },

  async storeImage(id, imageUri) {
    const directory = new Directory(Paths.document, "garments", id);
    directory.create({ intermediates: true, idempotent: true });
    const paths = {
      originalPath: `garments/${id}/cutout.png`,
      cutoutPath: `garments/${id}/cutout.png`,
      thumbPath: `garments/${id}/thumb.png`,
    };
    for (const name of ["cutout.png", "thumb.png"]) {
      const target = new File(directory, name);
      if (target.exists) target.delete();
      await new File(imageUri).copy(target);
    }
    return paths;
  },

  release() {
    // 아이폰 파일 주소는 놓아줄 것이 없다.
  },

  discardOriginal(photo) {
    // 사진 고르기가 앱 캐시 폴더에 둔 원본 사본만 지운다. 사진 앱의 원래 사진은 건드리지 않는다.
    if (!photo.originalUri.startsWith(Paths.cache.uri)) return;
    const original = new File(photo.originalUri);
    if (original.exists) original.delete();
  },

  resolve(path) {
    return Promise.resolve(new File(Paths.document, path).uri);
  },

  async readForUpload(path) {
    // 저장한 그림은 고른 사진 그대로라 HEIC 이거나, 위치 정보가 든 JPEG 이거나, 크다.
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
    const directory = new Directory(Paths.document, "garments");
    if (directory.exists) directory.delete();
    return Promise.resolve();
  },
};
