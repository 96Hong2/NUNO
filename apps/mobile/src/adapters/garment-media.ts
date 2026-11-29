import type { GarmentMedia, PreparedPhoto, RenderedGarment } from "@nuno/wardrobe";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Image } from "react-native";

/** 올리기용으로 다시 구울 때 긴 변 상한. 기술 검토의 옷 원본 기준과 같다 */
const UPLOAD_MAX_SIDE = 2048;

const startsWith = (bytes: Uint8Array, head: readonly number[]) =>
  bytes.length >= head.length && head.every((b, i) => bytes[i] === b);

/** 서버가 그대로 받는 꼴인지. 서버는 PNG 와 JPEG 만 받는다 */
const isPngOrJpeg = (bytes: Uint8Array) =>
  startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) || startsWith(bytes, [0xff, 0xd8, 0xff]);

/** 견본 옷 그림(WebP)인지. 투명한 배경을 지키려고 PNG 로 굽는다 */
const isWebp = (bytes: Uint8Array) =>
  startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
  bytes.length >= 12 &&
  String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";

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
 * 완성 룩 접수 때 올리는 그림만 서버가 받는 꼴(PNG, JPEG)로 다시 굽는다.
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
    const file = new File(Paths.document, path);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isPngOrJpeg(bytes)) return bytes;
    // 고른 사진(HEIC)과 견본 WebP 는 서버가 받지 않아 다시 굽는다. 저장한 그림은 그대로 둔다.
    const context = ImageManipulator.manipulate(file.uri);
    const { width, height } = await size(file.uri);
    if (Math.max(width, height) > UPLOAD_MAX_SIDE) {
      context.resize(width >= height ? { width: UPLOAD_MAX_SIDE } : { height: UPLOAD_MAX_SIDE });
    }
    const image = await context.renderAsync();
    const saved = await image.saveAsync(
      isWebp(bytes) ? { format: SaveFormat.PNG } : { format: SaveFormat.JPEG, compress: 0.9 },
    );
    const output = new File(saved.uri);
    try {
      return new Uint8Array(await output.arrayBuffer());
    } finally {
      if (output.exists) output.delete();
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
};
