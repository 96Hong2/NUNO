import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { OverlayFooter, OverlayHeader } from "./overlay-screen";
import { Text } from "./text";
import { KEYBOARD_SCROLL } from "./keyboard-scroll";

interface FlowScreenProps {
  /** 오른쪽 위 「2 / 4」. 없으면 비운다. */
  step?: string;
  title: string;
  sub?: string;
  onBack: () => void;
  /** 왼쪽 위 단추. 첫 단계는 닫기(✕), 나머지는 뒤로(‹) */
  backKind?: "back" | "close";
  children: ReactNode;
  /** 화면 아래에 붙는 단추 */
  footer?: ReactNode;
  /** 화면 전체를 덮는 시트. 본문 스크롤 밖에 그린다 */
  overlay?: ReactNode;
  dark?: boolean;
  /** 본문 스크롤. 손가락으로 붓이나 자르기 모서리를 끄는 동안 끈다 */
  scrollEnabled?: boolean;
}

/** 옷 넣기 네 단계 화면의 공통 틀: 덮는 화면 머리 줄, 제목, 설명, 본문, 아래 고정 버튼 줄 */
export function FlowScreen(props: FlowScreenProps) {
  const dark = props.dark === true;
  return (
    <View style={[styles.screen, dark && styles.screenDark]}>
      {/* 어두운 촬영과 자르기 화면에서도 맨 위 시각과 배터리가 보이게 글자색을 바꾼다 */}
      <Stack.Screen options={{ statusBarStyle: dark ? "light" : "dark" }} />
      <OverlayHeader
        dark={dark}
        onBack={props.onBack}
        backKind={props.backKind}
        right={
          props.step ? <Text style={[styles.step, dark && styles.light]}>{props.step}</Text> : null
        }
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        {...KEYBOARD_SCROLL}
        automaticallyAdjustKeyboardInsets
        scrollEnabled={props.scrollEnabled !== false}
      >
        <Text role="heading" aria-level={1} style={[styles.title, dark && styles.light]}>
          {props.title}
        </Text>
        {props.sub ? <Text style={[styles.sub, dark && styles.subDark]}>{props.sub}</Text> : null}
        {props.children}
      </ScrollView>
      {props.footer ? <OverlayFooter dark={dark}>{props.footer}</OverlayFooter> : null}
      {props.overlay}
    </View>
  );
}

interface PrimaryButtonProps {
  label: string;
  onPress: () => void;
  /** 누를 수 없다(진행 중 등). */
  disabled?: boolean;
  /** 회색으로 보이지만 누르면 무엇이 빠졌는지 알림을 띄운다. */
  dimmed?: boolean;
}

export function PrimaryButton({ label, onPress, disabled, dimmed }: PrimaryButtonProps) {
  const off = disabled === true || dimmed === true;
  return (
    <Pressable
      role="button"
      disabled={disabled}
      aria-disabled={off}
      onPress={onPress}
      style={StyleSheet.flatten([styles.primary, off && styles.primaryOff])}
    >
      <Text style={[styles.primaryLabel, off && styles.primaryLabelOff]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FCFBFA" },
  screenDark: { backgroundColor: "#151314" },
  scroll: { flex: 1 },
  step: { fontSize: 15, color: "#5F5C56", paddingRight: 12 },
  light: { color: "#fff" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  title: { fontSize: 26, fontWeight: "800", color: "#151314", marginTop: 8 },
  sub: { fontSize: 15, lineHeight: 22, color: "#5F5C56" },
  subDark: { color: "#C9C6C0" },
  primary: {
    alignItems: "center",
    paddingVertical: 17,
    borderRadius: 14,
    backgroundColor: "#151314",
  },
  primaryOff: { backgroundColor: "#E7E6E3" },
  primaryLabel: { color: "#fff", fontSize: 17, fontWeight: "700" },
  primaryLabelOff: { color: "#5F5C56" },
});
