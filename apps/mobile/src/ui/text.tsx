import type { ComponentProps } from "react";
import { Text as NativeText } from "react-native";

/**
 * 화면 글자는 모두 이 부품으로 그린다. 아이폰은 그냥 두면 「옷장에」 를 「옷|장에」 로 끊어, 어절 단위로만 줄을 바꾸게 한다.
 * 웹은 korean-line-break.web.ts 의 규칙이 같은 일을 한다.
 */
export function Text(props: ComponentProps<typeof NativeText>) {
  return <NativeText lineBreakStrategyIOS="hangul-word" {...props} />;
}
