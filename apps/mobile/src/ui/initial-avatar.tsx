import { StyleSheet, View } from "react-native";
import { COLOR } from "./theme";
import { Text } from "./text";

/**
 * 이름 첫 글자 원. 남의 프로필, 팔로워 목록, 받는 화면 만든 사람 줄이 쓴다.
 * 남의 대표 트윈 꾸밈은 서버에 판 해시만 있어 그리지 못해 첫 글자로 보인다.
 */
export function InitialAvatar({ name, size }: { name: string; size: number }) {
  const initial = [...name.trim()][0] ?? "?";
  return (
    <View
      aria-hidden
      style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Text style={[styles.initial, { fontSize: Math.round(size * 0.38) }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: "center", justifyContent: "center", backgroundColor: COLOR.neutral },
  initial: { fontWeight: "700", color: COLOR.sub },
});
