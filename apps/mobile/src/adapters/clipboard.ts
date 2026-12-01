import { setStringAsync } from "expo-clipboard";

/** 글을 클립보드에 쓴다. 권한이 없거나 쓰지 못하면 false 다 */
export async function copyText(text: string): Promise<boolean> {
  try {
    return await setStringAsync(text);
  } catch {
    return false;
  }
}
