import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** 온보딩 화면이 함께 쓰는 값. 개선 시안 v3 공통 규칙(frame.css)의 값을 옮겼다. */
export const FRAME = {
  ink: "#171517",
  canvas: "#FAF9F7",
  surface: "#FFFFFF",
  neutral: "#F1EFED",
  sub: "#5F5C58",
  muted: "#8A8682",
  line: "#E5E2DF",
  danger: "#C4314B",
  success: "#1E7B4F",
  gutter: 16,
  buttonHeight: 50,
  radius: 12,
} as const;

export const frameText = StyleSheet.create({
  title: { fontSize: 22, lineHeight: 30, fontWeight: "700", color: FRAME.ink },
  subtitle: { fontSize: 15, lineHeight: 22, color: FRAME.sub },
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
}

/** 온보딩 주요 버튼. 높이 50, 모서리 12, 글자 16/600. */
export function OnboardingButton({ label, onPress, disabled, dimmed }: OnboardingButtonProps) {
  const off = disabled === true || dimmed === true;
  return (
    <Pressable
      role="button"
      aria-disabled={off}
      disabled={disabled}
      onPress={onPress}
      style={StyleSheet.flatten([styles.button, off && styles.buttonOff])}
    >
      <Text style={[styles.label, off && styles.labelOff]}>{label}</Text>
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
    height: FRAME.buttonHeight,
    borderRadius: FRAME.radius,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: FRAME.ink,
  },
  buttonOff: { backgroundColor: "#E7E6E3" },
  label: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: "#fff" },
  labelOff: { color: FRAME.sub },
});
