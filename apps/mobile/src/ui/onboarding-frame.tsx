import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Spinner } from "./spinner";
import { COLOR, RADIUS, SIZE, SPACE, TEXT } from "./theme";
import { Text } from "./text";

/** 온보딩 화면이 함께 쓰는 값. 정본은 theme.ts 이고, 온보딩에서 줄여 쓰는 이름만 여기서 묶는다. */
export const FRAME = {
  ink: COLOR.ink,
  canvas: COLOR.canvas,
  surface: COLOR.surface,
  neutral: COLOR.neutral,
  sub: COLOR.sub,
  muted: COLOR.muted,
  line: COLOR.line,
  danger: COLOR.danger,
  /** 닉네임 「사용할 수 있는 닉네임이에요」 초록. theme.ts 에 아직 없는 색이다 */
  success: "#1E7B4F",
  gutter: SPACE.gutter,
  buttonHeight: SIZE.button,
  radius: RADIUS.button,
} as const;

export const frameText = StyleSheet.create({
  title: { ...TEXT.screen, color: COLOR.ink },
  subtitle: { ...TEXT.body, color: COLOR.sub },
});

/** 하단 고정 버튼 줄 높이(위 12, 버튼 50, 아래 안전 영역 + 8). 맨 앞 알림을 이 위에 띄울 때 쓴다. */
export function onboardingFooterHeight(bottomInset: number): number {
  return 12 + FRAME.buttonHeight + 8 + bottomInset;
}

interface OnboardingFooterProps {
  children: ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/** 화면 아래 버튼 줄. 위 12, 좌우 16, 아래는 안전 영역에 8 을 더한다. */
export function OnboardingFooter({ children, onLayout }: OnboardingFooterProps) {
  const insets = useSafeAreaInsets();
  return (
    <View onLayout={onLayout} style={[styles.footer, { paddingBottom: insets.bottom + 8 }]}>
      {children}
    </View>
  );
}

interface OnboardingButtonProps {
  label: string;
  onPress: () => void;
  /** 누를 수 없다 */
  disabled?: boolean;
  /** 회색으로 보이지만 누르면 무엇이 빠졌는지 알림을 띄운다 */
  dimmed?: boolean;
  /** 답을 기다린다. 누를 수 없고 글자 옆에 진행 표시를 보인다 */
  busy?: boolean;
}

/** 온보딩 주요 버튼. 높이 50, 모서리 12, 글자 16/600. */
export function OnboardingButton({ label, onPress, disabled, dimmed, busy = false }: OnboardingButtonProps) {
  const off = disabled === true || dimmed === true;
  return (
    <Pressable
      role="button"
      aria-disabled={off || busy}
      aria-busy={busy}
      disabled={disabled || busy}
      onPress={onPress}
      style={StyleSheet.flatten([styles.button, off && styles.buttonOff])}
    >
      <Text style={[styles.label, off && styles.labelOff]}>{label}</Text>
      {busy ? <Spinner size="small" color="#fff" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  footer: {
    paddingTop: 12,
    paddingHorizontal: FRAME.gutter,
    gap: 10,
    backgroundColor: FRAME.canvas,
  },
  button: {
    flexDirection: "row",
    gap: 8,
    height: FRAME.buttonHeight,
    borderRadius: FRAME.radius,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: FRAME.ink,
  },
  buttonOff: { backgroundColor: "#E7E6E3" },
  label: { ...TEXT.button, color: "#fff" },
  labelOff: { color: FRAME.sub },
});
