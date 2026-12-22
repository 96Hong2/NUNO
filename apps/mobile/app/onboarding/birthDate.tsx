import { BIRTH_DATE_DEFAULT, BIRTH_DATE_MIN, isValidBirthDate } from "@nuno/profile";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { submitBirthDate, todayKst } from "../../src/composition/profile";
import { useAppToast } from "../../src/ui/app-toast";
import { BirthDateField } from "../../src/ui/birth-date-field";
import {
  FRAME,
  frameText,
  OnboardingButton,
  OnboardingFooter,
  onboardingFooterHeight,
} from "../../src/ui/onboarding-frame";
import { OnboardingHead } from "../../src/ui/onboarding-head";
import { useProfile } from "../../src/ui/profile-gate";
import { Text } from "../../src/ui/text";

// 닉네임 다음 화면. 날짜가 골라진 채 열려 「다음」 이 바로 눌린다.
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
        bottom: onboardingFooterHeight(insets.bottom) + 8,
      });
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.body}>
        <OnboardingHead step={2} />
        <Text role="heading" aria-level={1} style={[frameText.title, styles.title]}>
          {"생년월일을\n알려 주세요"}
        </Text>
        <Text style={[frameText.subtitle, styles.subtitle]}>생년월일은 프로필에 보이지 않아요</Text>
        <View style={styles.field}>
          <BirthDateField value={value} min={BIRTH_DATE_MIN} max={today} onChange={setValue} />
        </View>
        {value !== "" && !valid ? (
          <Text style={styles.error}>1900년 1월 1일부터 오늘까지 고를 수 있어요</Text>
        ) : null}
      </View>
      <OnboardingFooter>
        <OnboardingButton label="다음" disabled={disabled} onPress={() => void next()} />
      </OnboardingFooter>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FRAME.canvas },
  body: { flex: 1, paddingHorizontal: FRAME.gutter },
  title: { marginTop: 16 },
  subtitle: { marginTop: 8 },
  // 제목 묶음과 날짜 칸 사이는 24 다.
  field: { marginTop: 24, marginBottom: 16 },
  error: { fontSize: 13, lineHeight: 18, color: FRAME.danger },
});
