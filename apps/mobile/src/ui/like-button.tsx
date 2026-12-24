import { formatFollowCount } from "@nuno/social";
import { Pressable, StyleSheet, type ColorValue } from "react-native";
import { HeartIcon } from "./line-icon";
import { pressedState } from "./pressed-state";
import { Text } from "./text";

const CHERRY = "#B8233F";

/**
 * 좋아요 하트와 수. 켜면 채운 하트, 끄면 선 하트이고 둘 다 체리색이다. 수는 0 도 보인다.
 * 접근 이름은 「좋아요 N」 이고 눌린 상태를 aria-pressed 로 알린다.
 */
export function LikeButton({
  liked,
  count,
  onPress,
  size = 20,
  hole = "#fff",
  label,
  textColor = "#151314",
  testID,
}: {
  liked: boolean;
  count: number;
  onPress: () => void;
  size?: number;
  hole?: ColorValue;
  /** 접근 이름 앞에 붙일 대상(「<제목> 」) */
  label?: string;
  textColor?: ColorValue;
  testID?: string;
}) {
  const text = formatFollowCount(count);
  return (
    <Pressable
      role="button"
      testID={testID}
      aria-label={`${label ? `${label} ` : ""}좋아요 ${text}`}
      {...pressedState(liked)}
      hitSlop={6}
      onPress={onPress}
      style={styles.button}
    >
      <HeartIcon color={CHERRY} filled={liked} size={size} hole={hole} />
      <Text style={[styles.count, { color: textColor }]}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 },
  count: { fontSize: 13, fontWeight: "600" },
});
