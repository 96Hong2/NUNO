import { StyleSheet, View } from "react-native";
import { FRAME } from "./onboarding-frame";
import { Text } from "./text";

/** 닉네임, 생년월일, 트윈, 스타일, 옷, 룩. 간편 가입 화면은 단계에 세지 않는다. */
export const ONBOARDING_STEPS = 6;

/** 온보딩 머리 줄의 얇은 진행 막대와 「n / 6」. 남은 폭을 채우고 current 단계만큼 칠한다. */
export function StepDots({ current }: { current: number }) {
  return (
    <View style={styles.row}>
      <View
        role="progressbar"
        aria-label={`온보딩 ${current}단계`}
        aria-valuenow={current}
        aria-valuemax={ONBOARDING_STEPS}
        style={styles.track}
      >
        <View style={[styles.fill, { width: `${(current / ONBOARDING_STEPS) * 100}%` }]} />
      </View>
      <Text style={styles.count}>
        {current} / {ONBOARDING_STEPS}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: FRAME.line },
  fill: { height: 4, borderRadius: 2, backgroundColor: FRAME.ink },
  count: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: FRAME.sub },
});
