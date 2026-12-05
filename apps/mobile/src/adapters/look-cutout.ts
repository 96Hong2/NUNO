import { Directory, File, Paths } from "expo-file-system";
import GarmentVision from "../../modules/garment-vision";

/** 홈 화면 룩의 오린 그림을 두는 앱 문서 폴더. `home-look/<결과 ID 나 룩 ID>/cutout.png` */
const ROOT = "home-look";
/** 서명 주소 사진을 잠시 내려받는 앱 캐시 폴더. 오린 뒤 지운다 */
const DOWNLOADS = "home-look-download";

/**
 * 홈 화면 룩 누끼(아이폰). 완성 룩 사진에서 Apple Vision 으로 배경을 지운 그림을 문서 폴더에 쓴다.
 * 배경을 못 지웠으면 폴더를 남기지 않는다. 화면은 그때 원본을 흰 무대에 그대로 보인다.
 */
export const lookCutout = {
  supported: true,

  /** source 는 서명 주소나 기기 파일 주소다. 오린 그림의 문서 폴더 안 경로를 주고, 못 오렸으면 null 이다 */
  async cut(folder: string, source: string): Promise<string | null> {
    const directory = new Directory(Paths.document, ROOT, folder);
    if (directory.exists) directory.delete();
    directory.create({ intermediates: true, idempotent: true });
    let downloaded: File | null = null;
    try {
      let local = source;
      if (/^https?:/.test(source)) {
        const cache = new Directory(Paths.cache, DOWNLOADS);
        cache.create({ intermediates: true, idempotent: true });
        const target = new File(cache, `${folder}.img`);
        if (target.exists) target.delete();
        downloaded = await File.downloadFileAsync(source, target, { idempotent: true });
        local = downloaded.uri;
      }
      const prepared = await GarmentVision.prepare(local, directory.uri);
      if (prepared.cutoutSource !== "vision") {
        directory.delete();
        return null;
      }
      // 배경 있는 원본 사본은 남기지 않는다
      const original = new File(directory, "original.png");
      if (original.exists) original.delete();
      return `${ROOT}/${folder}/cutout.png`;
    } catch {
      if (directory.exists) directory.delete();
      return null;
    } finally {
      if (downloaded?.exists) downloaded.delete();
    }
  },

  resolve(path: string): string {
    return new File(Paths.document, path).uri;
  },

  remove(folder: string): void {
    const directory = new Directory(Paths.document, ROOT, folder);
    if (directory.exists) directory.delete();
  },

  removeAll(): void {
    const directory = new Directory(Paths.document, ROOT);
    if (directory.exists) directory.delete();
  },
};
