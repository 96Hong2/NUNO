import { copyText } from "./clipboard";

/** 웹에는 시스템 공유 시트가 없어 링크를 클립보드에 복사한다 */
export async function openShareSheet(link: string): Promise<"shared" | "copied" | "copy_failed"> {
  return (await copyText(link)) ? "copied" : "copy_failed";
}
