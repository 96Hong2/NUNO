import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { legalInfo, openLink } from "../../src/composition/legal";
import { startSocialSignup, type SocialProvider } from "../../src/composition/profile";
import { useAppToast } from "../../src/ui/app-toast";
import { FRAME } from "../../src/ui/onboarding-frame";
import { Spinner } from "../../src/ui/spinner";
import { COLOR } from "../../src/ui/theme";
import { useProfile } from "../../src/ui/profile-gate";
import { SERVER_UNREACHED } from "../../src/ui/load-failed";
import { SignupHero } from "../../src/ui/signup-hero";
import { Text } from "../../src/ui/text";

const KAKAO_YELLOW = "#FEE500";
const KAKAO_LABEL = "rgba(0, 0, 0, 0.85)";
const BUTTON_HEIGHT = 52;

const SIGNUP_FAILED = {
  unreachable: SERVER_UNREACHED,
  accountDeleted: "삭제된 계정이에요",
  failed: "가입하지 못했어요. 다시 시도해 주세요",
} as const;

// 새로 설치한 기기의 첫 화면 「간편 가입」. 두 버튼 모두 서버 계정으로 로그인한 뒤 닉네임 화면으로 간다.
// 서버 주소가 없는 빌드는 서버 계정 없이 넘어간다. 피팅룸의 Apple 가입 시트와는 따로 돈다.
export default function SignupScreen() {
  const { refresh } = useProfile();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const legal = legalInfo();
  // 답을 기다리는 버튼. 그 버튼은 기호 자리에 진행 표시를 보이고 다른 버튼은 흐려진다.
  const [busy, setBusy] = useState<SocialProvider | null>(null);

  const toastAboveButtons = (message: string) =>
    toast.show(message, [], { bottom: insets.bottom + 16 + BUTTON_HEIGHT * 2 + 12 + 40 });

  const start = async (provider: SocialProvider) => {
    if (busy) return;
    setBusy(provider);
    try {
      const outcome = await startSocialSignup(provider);
      if (outcome === "signedIn" || outcome === "deletionCancelled") {
        if (outcome === "deletionCancelled") toastAboveButtons("계정 삭제를 취소했어요");
        await refresh();
        return;
      }
      toastAboveButtons(SIGNUP_FAILED[outcome]);
    } catch {
      toastAboveButtons(SIGNUP_FAILED.failed);
    }
    setBusy(null);
  };

  return (
    <View
      style={[styles.screen, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}
    >
      <SignupHero />
      <View style={styles.copy}>
        <Text style={styles.brand}>NUNO</Text>
        <Text role="heading" aria-level={1} style={styles.title}>
          내 옷을 트윈에게 입혀 보세요
        </Text>
        <Text style={styles.subtitle}>옷 사진만 넣으면 트윈이 대신 입어 봐요</Text>
      </View>
      <View style={styles.buttons}>
        <Pressable
          role="button"
          aria-disabled={busy !== null}
          aria-busy={busy === "kakao"}
          onPress={() => void start("kakao")}
          style={StyleSheet.flatten([styles.button, styles.kakao, busy === "google" && styles.waiting])}
        >
          {busy === "kakao" ? <WaitingMark color={KAKAO_LABEL} /> : <KakaoSymbol />}
          <Text style={[styles.label, { color: KAKAO_LABEL }]}>카카오로 시작하기</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-disabled={busy !== null}
          aria-busy={busy === "google"}
          onPress={() => void start("google")}
          style={StyleSheet.flatten([styles.button, styles.google, busy === "kakao" && styles.waiting])}
        >
          {busy === "google" ? <WaitingMark color={FRAME.ink} /> : <GoogleMark />}
          <Text style={[styles.label, { color: FRAME.ink }]}>Google로 시작하기</Text>
        </Pressable>
      </View>
      <Text style={styles.terms}>
        시작하면 <LegalLink label="이용약관" url={legal.termsUrl} />과{" "}
        <LegalLink label="개인정보 처리방침" url={legal.privacyUrl} />에 동의하게 돼요
      </Text>
    </View>
  );
}

function LegalLink({ label, url }: { label: string; url: string | null }) {
  if (!url) return <Text style={styles.termsStrong}>{label}</Text>;
  return (
    <Text role="link" onPress={() => void openLink(url)} style={styles.termsStrong}>
      {label}
    </Text>
  );
}

/** 기호와 같은 자리에 놓는 진행 표시. 크기가 같아 버튼 글자가 움직이지 않는다 */
function WaitingMark({ color }: { color: string }) {
  return (
    <View style={styles.icon}>
      <Spinner size="small" color={color} />
    </View>
  );
}

/** 카카오 버튼 왼쪽 말풍선 기호. 상표 그림 파일 대신 타원과 꼬리 두 도형으로 그린다. */
function KakaoSymbol() {
  return (
    <View aria-hidden style={styles.icon}>
      <View style={styles.bubble} />
      <View style={styles.tail} />
    </View>
  );
}

/** Google 버튼 왼쪽 G. 그림 파일 없이 글자 하나에 네 색을 겹쳐 그린다. */
function GoogleMark() {
  return (
    <View aria-hidden style={styles.icon}>
      <Text style={[styles.g, { color: "#4285F4" }]}>G</Text>
      <View style={[styles.gClip, styles.gTop]}>
        <Text style={[styles.g, { color: "#EA4335" }]}>G</Text>
      </View>
      <View style={[styles.gClip, styles.gLeft]}>
        <Text style={[styles.g, styles.gShiftLeft, { color: "#FBBC05" }]}>G</Text>
      </View>
      <View style={[styles.gClip, styles.gBottom]}>
        <Text style={[styles.g, styles.gShiftBottom, { color: "#34A853" }]}>G</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: FRAME.canvas },
  copy: { marginTop: 28, paddingHorizontal: FRAME.gutter, alignItems: "center" },
  brand: { fontSize: 13, lineHeight: 18, fontWeight: "700", letterSpacing: 3, color: COLOR.brand },
  title: {
    marginTop: 8,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "700",
    color: FRAME.ink,
    textAlign: "center",
  },
  subtitle: { marginTop: 8, fontSize: 15, lineHeight: 22, color: FRAME.sub, textAlign: "center" },
  buttons: { marginTop: 32, paddingHorizontal: FRAME.gutter, gap: 12 },
  button: {
    height: BUTTON_HEIGHT,
    borderRadius: FRAME.radius,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  kakao: { backgroundColor: KAKAO_YELLOW },
  google: { backgroundColor: FRAME.surface, borderWidth: 1, borderColor: "#DADCE0" },
  waiting: { opacity: 0.5 },
  label: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  terms: {
    marginTop: 16,
    paddingHorizontal: FRAME.gutter,
    fontSize: 12,
    lineHeight: 16,
    color: FRAME.muted,
    textAlign: "center",
  },
  termsStrong: { fontWeight: "600", color: FRAME.sub },
  icon: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  bubble: { width: 20, height: 17, borderRadius: 10, backgroundColor: "#000" },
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
  g: { width: 20, fontSize: 19, lineHeight: 20, fontWeight: "800", textAlign: "center" },
  gClip: { position: "absolute", overflow: "hidden" },
  gTop: { left: 0, top: 0, width: 20, height: 8 },
  gLeft: { left: 0, top: 6, width: 8, height: 9 },
  gShiftLeft: { marginTop: -6 },
  gBottom: { left: 3, top: 13, width: 13, height: 7 },
  gShiftBottom: { marginLeft: -3, marginTop: -13 },
});
