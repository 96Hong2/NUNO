import { Platform, type ScrollViewProps } from "react-native";

/**
 * 입력 칸과 함께 보이는 세로 스크롤에 넘기는 값.
 * 화면을 밀면 키보드를 내리고, 키보드가 떠 있어도 버튼과 목록 줄은 첫 누름에 눌린다.
 * 웹은 손으로 밀지 않은 스크롤에도 입력을 놓아 버려 밀 때 내리기를 켜지 않는다.
 */
export const KEYBOARD_SCROLL: Pick<
  ScrollViewProps,
  "keyboardDismissMode" | "keyboardShouldPersistTaps"
> = {
  keyboardDismissMode: Platform.OS === "web" ? "none" : "on-drag",
  keyboardShouldPersistTaps: "handled",
};
