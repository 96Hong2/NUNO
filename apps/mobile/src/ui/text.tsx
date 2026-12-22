import type { ComponentProps } from "react";
import { Text as NativeText } from "react-native";
import { MAX_FONT_SCALE } from "./font-scale";

/**
 * 화면 글자는 모두 이 부품으로 그린다. 아이폰은 그냥 두면 「옷장에」 를 「옷|장에」 로 끊어, 어절 단위로만 줄을 바꾸게 한다.
 * 웹은 korean-line-break.web.ts 의 규칙이 같은 일을 한다.
 * 아이폰 설정에서 키운 글자는 MAX_FONT_SCALE 까지만 따라 키운다.
 */
export function Text(props: ComponentProps<typeof NativeText>) {
  return (
    <NativeText
      lineBreakStrategyIOS="hangul-word"
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      {...props}
    />
  );
}
