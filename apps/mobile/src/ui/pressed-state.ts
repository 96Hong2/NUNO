import { Platform } from "react-native";

/**
 * 켜고 끄는 버튼의 켜진 상태. Pressable 에 펼쳐 넣는다: `<Pressable {...pressedState(on)} />`.
 * react-native 는 aria-pressed 를 아이폰에 넘기지 않아, 화면 읽어 주기가 켜졌는지 읽지 못한다.
 * 켜고 끄지 않는 자리(undefined)에는 상태를 붙이지 않는다. 아이폰에는 「선택됨」 으로 읽히는 aria-selected 를 준다.
 */
export function pressedState(on: boolean | undefined) {
  return Platform.OS === "web" ? { "aria-pressed": on } : { "aria-selected": on };
}
