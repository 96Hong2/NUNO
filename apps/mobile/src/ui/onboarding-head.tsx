import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackIcon } from "./line-icon";
import { FRAME } from "./onboarding-frame";
import { StepDots } from "./step-dots";
import { Text } from "./text";

interface OnboardingHeadProps {
  step: number;
  /** 앞 단계 경로. 쌓인 화면이 없을 때(새로고침, 깊은 링크) 이리로 간다. 없으면 「‹」 를 두지 않는다 */
  previous?: Href;
  /** 「‹」 를 누를 때 경로 대신 할 일 */
  onBack?: () => void;
  /** 없으면 「건너뛰기」 를 두지 않는다(닉네임, 생년월일처럼 꼭 받아야 하는 단계) */
  onSkip?: () => void;
}

/**
 * 온보딩 머리 줄. 상단 안전 영역 바로 아래 44 에 왼쪽 「‹」, 진행 막대와 「n / 6」, 오른쪽 「건너뛰기」 를 둔다.
 * 「‹」 는 쌓인 앞 화면으로 돌아가 그 화면에서 고른 값을 그대로 보인다.
 * 내용을 내려도 자리에 남도록 화면의 ScrollView 밖에 둔다.
 * 화면 좌우 여백 16 안에 두고, 「‹」 누르는 영역 44 의 왼쪽을 화면 끝 4 에 맞춘다.
 */
export function OnboardingHead({ step, previous, onBack, onSkip }: OnboardingHeadProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const back = () => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else if (previous) router.replace(previous);
  };
  const hasBack = onBack !== undefined || previous !== undefined;
  return (
    <View style={[styles.row, { marginTop: insets.top }]}>
      {hasBack ? (
        <Pressable role="button" aria-label="이전 단계" onPress={back} style={styles.back}>
          <BackIcon color={FRAME.ink} />
        </Pressable>
      ) : null}
      <StepDots current={step} />
      {onSkip ? (
        <Pressable role="button" onPress={onSkip} style={styles.skip}>
          <Text style={styles.skipLabel}>건너뛰기</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  back: { width: 44, height: 44, marginLeft: -12, alignItems: "center", justifyContent: "center" },
  skip: { height: 44, paddingLeft: 8, justifyContent: "center" },
  skipLabel: { fontSize: 15, fontWeight: "500", color: FRAME.sub },
});
