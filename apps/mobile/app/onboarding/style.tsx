import { STYLE_TAGS_MAX, toggleStyleTag } from "@nuno/profile";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { finishStyleStep, saveStyleChoice } from "../../src/composition/profile";
import { useProfile } from "../../src/ui/profile-gate";
import { OnboardingHead } from "../../src/ui/onboarding-head";
import { toastAboveFooter, useAppToast } from "../../src/ui/app-toast";
import { StyleTagChips } from "../../src/ui/style-tag-chips";

// 온보딩 2단계. 「다음」 은 고른 태그를 저장하고 3단계로, 「나중에 고를게요」 는 저장 없이 3단계로 간다.
// 「건너뛰기」 는 온보딩을 끝내며, 프로필을 다시 읽으면 루트의 Stack.Protected 가 홈으로 보낸다.
export default function StyleScreen() {
  const { refresh } = useProfile();
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const toastAbove = { bottom: toastAboveFooter(insets.bottom) };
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
    else if (result.reason === "max") toast.show(`${STYLE_TAGS_MAX}개까지 고를 수 있어요`, [], toastAbove);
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
      <ScrollView contentContainerStyle={styles.body}>
        <OnboardingHead step={2} previous="/onboarding/twin" onSkip={() => void finish()} />
        <Text role="heading" aria-level={1} style={styles.title}>
          좋아하는 스타일을 골라 주세요
        </Text>
        <Text style={styles.subtitle}>고른 스타일은 마이 프로필에 해시태그로 보여요</Text>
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

      <Pressable
        role="button"
        onPress={next}
        style={StyleSheet.flatten([
          styles.button,
          { marginBottom: 12 + insets.bottom },
          selected.length === 0 && styles.buttonIdle,
        ])}
      >
        <Text style={styles.buttonLabel}>다음</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FCFBFA" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  title: { fontSize: 24, fontWeight: "700" },
  subtitle: { fontSize: 15, lineHeight: 22, color: "#5F5C56" },
  count: { fontSize: 14, color: "#555" },
  later: { alignSelf: "center", paddingVertical: 8 },
  laterLabel: { fontSize: 14, color: "#777", textDecorationLine: "underline" },
  // 아래 단추 높이 52, 바닥 12 + safe area. 맨 앞 알림은 toastAboveFooter 로 이 위에 뜬다.
  button: {
    height: 52,
    marginHorizontal: 20,
    marginTop: 8,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#111",
  },
  buttonIdle: { backgroundColor: "#c8c8c8" },
  buttonLabel: { color: "#fff", fontSize: 17, fontWeight: "600" },
});
