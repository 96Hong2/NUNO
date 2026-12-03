import { File, Paths } from "expo-file-system";
import { Share } from "react-native";

/**
 * 시스템 공유 시트를 연다. 서버가 표시를 구운 사본(`<링크>/image.jpg`)을 캐시에 받아 파일로 싣는다.
 * iOS 시트는 원격 주소를 넘기면 사진을 싣지 않아 파일 주소를 넘긴다. 사진을 받지 못하면 링크만 싣는다.
 */
export async function openShareSheet(link: string): Promise<"shared" | "copied" | "copy_failed"> {
  const target = new File(Paths.cache, `share-${Date.now()}.jpg`);
  const fileUrl = await File.downloadFileAsync(`${link}/image.jpg`, target, { idempotent: true })
    .then((file) => file.uri)
    .catch(() => null);
  await Share.share(fileUrl ? { url: fileUrl, message: link } : { message: link });
  return "shared";
}
