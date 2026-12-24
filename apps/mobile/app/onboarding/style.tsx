import { STYLE_TAGS_MAX, toggleStyleTag } from "@nuno/profile";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { finishStyleStep, saveStyleChoice } from "../../src/composition/profile";
import { useProfile } from "../../src/ui/profile-gate";
import { OnboardingHead } from "../../src/ui/onboarding-head";
import { useAppToast } from "../../src/ui/app-toast";
import {
  FRAME,
  frameText,
  OnboardingButton,
  OnboardingFooter,
  onboardingFooterHeight,
} from "../../src/ui/onboarding-frame";
import { StyleTagChips } from "../../src/ui/style-tag-chips";
import { Text } from "../../src/ui/text";

// 온보딩 4단계. 「다음」 은 고른 태그를 저장하고 5단계로, 「나중에 고를게요」 는 저장 없이 5단계로 간다.
// 「건너뛰기」 는 온보딩을 끝내며, 프로필을 다시 읽으면 루트의 Stack.Protected 가 홈으로 보낸다.
export default function StyleScreen() {
  const { refresh } = useProfile();
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const toastAbove = { bottom: onboardingFooterHeight(insets.bottom) + 8 };
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await finishStyleStep();
      await refresh();
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : String(caught), [], toastAbove);
      setSaving(false);
    }
  };

  const toggle = (tag: string) => {
    const result = toggleStyleTag(selected, tag);
    if (result.ok) setSelected(result.selected);
    else if (result.reason === "max")
      toast.show(`${STYLE_TAGS_MAX}개까지 고를 수 있어요`, [], toastAbove);
  };

  const next = () => {
    if (selected.length === 0) {
      toast.show("스타일을 하나 이상 골라 주세요", [], toastAbove);
      return;
    }
    if (saving) return;
    setSaving(true);
    void saveStyleChoice(selected).then(
      () => {
        setSaving(false);
        router.navigate("/onboarding/outfit");
      },
      (caught: unknown) => {
        setSaving(false);
        toast.show(String(caught), [], toastAbove);
      },
    );
  };

  return (
    <View style={styles.screen}>
      <View style={styles.top}>
        <OnboardingHead step={4} previous="/onboarding/twin" onSkip={() => void finish()} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text role="heading" aria-level={1} style={[frameText.title, styles.title]}>
          좋아하는 스타일을 골라 주세요
        </Text>
        <Text style={frameText.subtitle}>고른 스타일은 마이 프로필에 해시태그로 보여요</Text>
        <Text style={styles.count}>
          {selected.length} / {STYLE_TAGS_MAX}
        </Text>
        <StyleTagChips selected={selected} onToggle={toggle} />
        <Pressable
          role="button"
          onPress={() => router.navigate("/onboarding/outfit")}
          style={styles.later}
        >
          <Text style={styles.laterLabel}>나중에 고를게요</Text>
        </Pressable>
      </ScrollView>

      <OnboardingFooter>
        <OnboardingButton label="다음" dimmed={selected.length === 0} onPress={next} />
      </OnboardingFooter>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FRAME.canvas },
  top: { paddingHorizontal: FRAME.gutter },
  body: { paddingHorizontal: FRAME.gutter, paddingBottom: 24, gap: 12 },
  title: { marginTop: 16 },
  count: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: FRAME.sub },
  later: { alignSelf: "center", minHeight: 44, justifyContent: "center" },
  laterLabel: { fontSize: 14, color: FRAME.sub, textDecorationLine: "underline" },
});
