import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { startSocialSignup, type SocialProvider } from "../../src/composition/profile";
import { useAppToast } from "../../src/ui/app-toast";
import { FRAME, frameText, onboardingFooterHeight } from "../../src/ui/onboarding-frame";
import { useProfile } from "../../src/ui/profile-gate";

const KAKAO_YELLOW = "#FEE500";
const KAKAO_LABEL = "rgba(0, 0, 0, 0.85)";

// 새로 설치한 기기의 첫 화면 「간편 가입」. 두 버튼 모두 실제 로그인 없이 가입된 것처럼 닉네임 화면으로 간다.
// 서버 계정은 만들지 않는다. 피팅룸의 Apple 가입 시트와는 따로 돈다.
export default function SignupScreen() {
  const { refresh } = useProfile();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);

  const start = async (provider: SocialProvider) => {
    if (busy) return;
    setBusy(true);
    try {
      await startSocialSignup(provider);
      await refresh();
    } catch {
      toast.show("가입하지 못했어요. 다시 시도해 주세요", [], {
        bottom: onboardingFooterHeight(insets.bottom) + 60,
      });
      setBusy(false);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.brand}>
        <Text role="heading" aria-level={1} style={styles.logo}>
          NUNO
        </Text>
        <Text style={[frameText.subtitle, styles.center]}>내 옷을 트윈에게 입혀 보세요</Text>
      </View>
      <View style={[styles.buttons, { paddingBottom: insets.bottom + 8 }]}>
        <Pressable
          role="button"
          aria-disabled={busy}
          onPress={() => void start("kakao")}
          style={StyleSheet.flatten([styles.button, styles.kakao])}
        >
          <KakaoBubble />
          <Text style={[styles.label, { color: KAKAO_LABEL }]}>카카오로 시작하기</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-disabled={busy}
          onPress={() => void start("google")}
          style={StyleSheet.flatten([styles.button, styles.google])}
        >
          <Text aria-hidden style={styles.gMark}>
            G
          </Text>
          <Text style={[styles.label, { color: FRAME.ink }]}>Google로 시작하기</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** 카카오 버튼 왼쪽 말풍선. 상표 그림 파일 대신 타원과 꼬리 두 도형으로 그린다. */
function KakaoBubble() {
  return (
    <View aria-hidden style={styles.icon}>
      <View style={styles.bubble} />
      <View style={styles.tail} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FRAME.canvas },
  brand: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  logo: { fontSize: 36, lineHeight: 44, fontWeight: "800", letterSpacing: 2, color: FRAME.ink },
  center: { textAlign: "center" },
  buttons: { paddingTop: 12, paddingHorizontal: FRAME.gutter, gap: 10 },
  button: {
    height: FRAME.buttonHeight,
    borderRadius: FRAME.radius,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  kakao: { backgroundColor: KAKAO_YELLOW },
  google: { backgroundColor: FRAME.surface, borderWidth: 1, borderColor: FRAME.line },
  label: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  icon: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  bubble: { width: 20, height: 16, borderRadius: 10, backgroundColor: "#000" },
  tail: {
    position: "absolute",
    left: 4,
    bottom: 0,
    width: 0,
    height: 0,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderTopWidth: 6,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: "#000",
  },
  gMark: {
    width: 20,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "700",
    textAlign: "center",
    color: "#4285F4",
  },
});
