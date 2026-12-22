import { followButtonLabel } from "@nuno/social";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { CHERRY } from "./garment-card";
import { COLOR } from "./theme";
import { Text } from "./text";

/**
 * 「팔로우」, 「팔로잉」 단추. solid 는 남의 프로필 줄 너비 단추(체리 바탕 / 회색 바탕),
 * outline 은 대표 룩 작성자 줄과 팔로워 목록 줄의 작은 테두리 단추(검은 테두리 / 회색 테두리)다.
 */
export function FollowButton({
  following,
  variant,
  busy = false,
  name,
  onPress,
  style,
}: {
  following: boolean;
  variant: "solid" | "outline";
  busy?: boolean;
  /** 접근 이름에 붙일 상대 이름. 목록 줄처럼 단추가 여럿이면 준다 */
  name?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const label = followButtonLabel(following);
  const solid = variant === "solid";
  return (
    <Pressable
      role="button"
      aria-label={name ? `${name} ${label}` : label}
      disabled={busy}
      onPress={onPress}
      style={[
        solid ? styles.solid : styles.outline,
        solid && (following ? styles.solidOn : styles.solidOff),
        !solid && (following ? styles.outlineOn : styles.outlineOff),
        style,
      ]}
    >
      <Text style={[styles.label, solid && !following && styles.labelOnCherry]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  solid: { height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  solidOff: { backgroundColor: CHERRY },
  solidOn: { backgroundColor: COLOR.neutral },
  outline: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.surface,
  },
  outlineOff: { borderColor: COLOR.ink },
  outlineOn: { borderColor: COLOR.line },
  label: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  labelOnCherry: { color: "#fff" },
});
