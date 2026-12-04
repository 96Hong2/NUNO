import { StyleSheet, Text, View } from "react-native";
import { FRAME } from "./onboarding-frame";

/** 닉네임, 생년월일, 트윈, 스타일, 옷, 룩. 간편 가입 화면은 단계에 세지 않는다. */
export const ONBOARDING_STEPS = 6;

/** 온보딩 머리 줄의 점과 「n / 6」. current 번째 점까지 채운다. */
export function StepDots({ current }: { current: number }) {
  return (
    <View style={styles.row}>
      <View
        role="progressbar"
        aria-label={`온보딩 ${current}단계`}
        aria-valuenow={current}
        aria-valuemax={ONBOARDING_STEPS}
        style={styles.dots}
      >
        {Array.from({ length: ONBOARDING_STEPS }, (_, index) => (
          <View key={index} style={[styles.dot, index < current && styles.filled]} />
        ))}
      </View>
      <Text style={styles.count}>
        {current} / {ONBOARDING_STEPS}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: FRAME.line },
  filled: { backgroundColor: FRAME.ink },
  count: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: FRAME.sub },
});
