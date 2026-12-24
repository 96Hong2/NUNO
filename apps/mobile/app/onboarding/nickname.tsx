import { DISPLAY_NAME_MAX, type NicknameCheck } from "@nuno/profile";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  cancelSocialSignup,
  checkNicknameAvailability,
  signupNickname,
  submitNickname,
} from "../../src/composition/profile";
import { useAppToast } from "../../src/ui/app-toast";
import {
  FRAME,
  frameText,
  OnboardingButton,
  OnboardingFooter,
  onboardingFooterHeight,
} from "../../src/ui/onboarding-frame";
import { OnboardingHead } from "../../src/ui/onboarding-head";
import { useProfile } from "../../src/ui/profile-gate";
import { Spinner } from "../../src/ui/spinner";
import { Text } from "../../src/ui/text";
import { TextInput } from "../../src/ui/text-input";

type CheckState = { kind: "idle" } | { kind: "checking" } | NicknameCheck;

const MESSAGE: Record<NicknameCheck["kind"], string> = {
  invalid: `닉네임은 1~${DISPLAY_NAME_MAX}자로 입력해 주세요`,
  taken: "이미 사용 중인 닉네임이에요",
  available: "사용할 수 있는 닉네임이에요",
};

// 간편 가입 다음 화면. 닉네임 하나만 묻고, 「중복 확인」 으로 쓸 수 있다고 나온 뒤에만 「다음」 이 눌린다.
// 칸을 고치면 확인 결과를 지워 다시 확인하게 한다. 저장한 닉네임은 서버 계정 닉네임과 마이 프로필 이름이 된다.
// 이미 닉네임이 있는 서버 계정으로 다시 가입하면 칸에 그 닉네임을 채워 둔다.
export default function NicknameScreen() {
  const { refresh } = useProfile();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(signupNickname);
  const latest = useRef(value);
  const [check, setCheck] = useState<CheckState>({ kind: "idle" });
  const [saving, setSaving] = useState(false);
  const confirmed = check.kind === "available";

  const change = (next: string) => {
    // 한글 자판이 조합을 끝내며 같은 글자로 다시 알리면 확인 결과를 지우지 않는다.
    if (next === latest.current) return;
    latest.current = next;
    setValue(next);
    setCheck({ kind: "idle" });
  };

  const runCheck = async () => {
    if (check.kind === "checking") return;
    const asked = value;
    setCheck({ kind: "checking" });
    try {
      const result = await checkNicknameAvailability(asked);
      // 확인하는 동안 칸을 고쳤으면 그 결과는 버린다.
      if (latest.current === asked) setCheck(result);
    } catch {
      if (latest.current === asked) setCheck({ kind: "idle" });
      toast.show("중복 확인을 하지 못했어요. 다시 시도해 주세요", [], {
        bottom: onboardingFooterHeight(insets.bottom) + 8,
      });
    }
  };

  const next = async () => {
    if (!confirmed || saving) return;
    setSaving(true);
    try {
      if ((await submitNickname(check.nickname)) === "taken") {
        // 확인한 뒤 저장하기 전에 다른 사람이 먼저 가져갔다.
        setCheck({ kind: "taken", nickname: check.nickname });
        setSaving(false);
        return;
      }
      await refresh();
    } catch {
      toast.show("저장하지 못했어요. 다시 시도해 주세요", [], {
        bottom: onboardingFooterHeight(insets.bottom) + 8,
      });
      setSaving(false);
    }
  };

  const back = () => {
    cancelSocialSignup();
    void refresh();
  };

  const message = check.kind === "idle" || check.kind === "checking" ? null : MESSAGE[check.kind];

  // 아이폰 자판이 올라오면 「다음」 을 자판 바로 위 8 에 둔다. 자판이 하단 안전 영역을 덮으므로 그만큼 뺀다.
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={-insets.bottom}
      style={styles.screen}
    >
      <View style={styles.top}>
        <OnboardingHead step={1} onBack={back} />
      </View>
      {/* 자판이 떠 있어도 「중복 확인」 첫 누름이 자판 내리기에 쓰이지 않게 handled 로 받는다. */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <Text role="heading" aria-level={1} style={[frameText.title, styles.title]}>
          {"앱에서 쓸 닉네임을\n정해 주세요"}
        </Text>
        <Text style={[frameText.subtitle, styles.subtitle]}>
          닉네임은 마이 프로필 이름으로 보여요
        </Text>
        <View style={styles.fieldRow}>
          <TextInput
            aria-label="닉네임"
            value={value}
            onChangeText={change}
            placeholder={`1~${DISPLAY_NAME_MAX}자`}
            placeholderTextColor={FRAME.muted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => void runCheck()}
            style={[styles.input, message !== null && !confirmed && styles.inputError]}
          />
          <Pressable
            role="button"
            aria-disabled={check.kind === "checking"}
            aria-busy={check.kind === "checking"}
            onPress={() => void runCheck()}
            style={styles.checkButton}
          >
            <Text style={[styles.checkLabel, check.kind === "checking" && styles.checkLabelWaiting]}>
              중복 확인
            </Text>
            {check.kind === "checking" ? (
              <Spinner size="small" color={FRAME.ink} style={styles.checkMark} />
            ) : null}
          </Pressable>
        </View>
        {message !== null ? (
          <Text role="status" style={[styles.message, confirmed ? styles.ok : styles.error]}>
            {message}
          </Text>
        ) : null}
      </ScrollView>
      <OnboardingFooter>
        <OnboardingButton
          label="다음"
          disabled={!confirmed}
          busy={saving}
          onPress={() => void next()}
        />
      </OnboardingFooter>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FRAME.canvas },
  scroll: { flex: 1 },
  top: { paddingHorizontal: FRAME.gutter },
  body: { paddingHorizontal: FRAME.gutter, paddingBottom: 16 },
  title: { marginTop: 16 },
  subtitle: { marginTop: 8 },
  fieldRow: { marginTop: 24, flexDirection: "row", gap: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    height: FRAME.buttonHeight,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#E7E6E3",
    borderRadius: FRAME.radius,
    backgroundColor: FRAME.surface,
    fontSize: 16,
    color: FRAME.ink,
  },
  inputError: { borderColor: FRAME.danger },
  checkButton: {
    height: FRAME.buttonHeight,
    paddingHorizontal: 16,
    borderRadius: FRAME.radius,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: FRAME.neutral,
  },
  checkLabel: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: FRAME.ink },
  // 글자 자리를 남겨 버튼 폭이 바뀌지 않게 한다.
  checkLabelWaiting: { opacity: 0 },
  checkMark: { position: "absolute" },
  message: { marginTop: 8, fontSize: 13, lineHeight: 18 },
  error: { color: FRAME.danger },
  ok: { color: FRAME.success },
});
