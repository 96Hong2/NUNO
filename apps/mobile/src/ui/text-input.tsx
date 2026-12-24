import type { ComponentProps } from "react";
import { TextInput as NativeTextInput } from "react-native";
import { MAX_FONT_SCALE } from "./font-scale";

/** 입력 칸은 모두 이 부품으로 그린다. 글자 크기 한도를 화면 글자(text.tsx)와 맞춘다. */
export function TextInput(props: ComponentProps<typeof NativeTextInput>) {
  return <NativeTextInput maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} />;
}
