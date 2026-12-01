import { BIRTH_DATE_DEFAULT, BIRTH_DATE_MIN, isValidBirthDate } from "@nuno/profile";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { submitBirthDate, todayKst } from "../../src/composition/profile";
import { toastAboveFooter, useAppToast } from "../../src/ui/app-toast";
import { BirthDateField } from "../../src/ui/birth-date-field";
import { useProfile } from "../../src/ui/profile-gate";

const INK = "#151314";
const SUB = "#5F5C56";
const PAPER = "#FCFBFA";

// 첫 실행 화면. 날짜가 골라진 채 열려 「다음」 이 바로 눌린다.
// 저장하면 프로필을 다시 읽고, 루트의 Stack.Protected 가 다음 화면으로 보낸다.
// 저장에 실패하면 「다음」 위에 맨 앞 알림을 띄운다. 날짜 범위 오류만 칸 아래에 둔다.
export default function BirthDateScreen() {
  const { refresh } = useProfile();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(BIRTH_DATE_DEFAULT);
  const [saving, setSaving] = useState(false);
  const today = todayKst();
  const valid = isValidBirthDate(value, today);
  const disabled = saving || !valid;

  const next = async () => {
    setSaving(true);
    try {
      await submitBirthDate(value);
      await refresh();
    } catch {
      toast.show("저장하지 못했어요. 다시 시도해 주세요", [], {
        bottom: toastAboveFooter(insets.bottom),
      });
      setSaving(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 52 }]}>
      <View style={styles.body}>
        <Text role="heading" aria-level={1} style={styles.title}>
          {"생년월일을\n알려 주세요"}
        </Text>
        <Text style={styles.subtitle}>생년월일은 프로필에 보이지 않아요</Text>
        <View style={styles.field}>
          <BirthDateField value={value} min={BIRTH_DATE_MIN} max={today} onChange={setValue} />
        </View>
        {value !== "" && !valid ? (
          <Text style={styles.error}>1900년 1월 1일부터 오늘까지 고를 수 있어요</Text>
        ) : null}
      </View>
      <View style={[styles.footer, { paddingBottom: 12 + insets.bottom }]}>
        <Pressable
          role="button"
          aria-disabled={disabled}
          disabled={disabled}
          onPress={() => void next()}
          style={StyleSheet.flatten([styles.button, disabled && styles.buttonDisabled])}
        >
          <Text style={[styles.buttonLabel, disabled && styles.buttonLabelDisabled]}>다음</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER },
  body: { flex: 1, paddingHorizontal: 20 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: "800", color: INK },
  subtitle: { marginTop: 8, fontSize: 15, lineHeight: 22, color: SUB },
  // 와이어프레임처럼 날짜 칸을 부제 바로 아래(위 8, 아래 16)에 둔다.
  field: { marginTop: 8, marginBottom: 16 },
  error: { fontSize: 13, lineHeight: 18, color: "#B8233F" },
  footer: { paddingHorizontal: 20 },
  button: {
    height: 54,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  buttonDisabled: { backgroundColor: "#E7E6E3" },
  buttonLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonLabelDisabled: { color: SUB },
});
