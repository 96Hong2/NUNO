import { POST_SAVE_LABEL } from "@nuno/feed";
import { formatFollowCount } from "@nuno/social";
import { Pressable, StyleSheet, type ColorValue } from "react-native";
import { BookmarkIcon } from "./line-icon";
import { pressedState } from "./pressed-state";
import { COLOR } from "./theme";
import { Text } from "./text";

/**
 * 게시물 저장 북마크. 저장하면 채운 북마크, 아니면 선 북마크이고 둘 다 글자색이다.
 * count 를 주면(게시물 상세) 오른쪽에 저장 수를 보인다. 피드 카드는 수가 없다.
 * 접근 이름은 「<label> 게시물 저장」(수가 있으면 「게시물 저장 N」)이고 저장 상태는 aria-pressed 로 알린다.
 */
export function BookmarkButton({
  saved,
  count,
  onPress,
  size = 18,
  hole = COLOR.canvas,
  label,
  testID,
}: {
  saved: boolean;
  count?: number;
  onPress: () => void;
  size?: number;
  hole?: ColorValue;
  /** 접근 이름 앞에 붙일 대상(「<제목> 」) */
  label?: string;
  testID?: string;
}) {
  const text = count === undefined ? null : formatFollowCount(count);
  return (
    <Pressable
      role="button"
      testID={testID}
      aria-label={`${label ? `${label} ` : ""}${POST_SAVE_LABEL}${text === null ? "" : ` ${text}`}`}
      {...pressedState(saved)}
      hitSlop={6}
      onPress={onPress}
      style={styles.button}
    >
      <BookmarkIcon color={COLOR.ink} filled={saved} size={size} hole={hole} />
      {text === null ? null : <Text style={styles.count}>{text}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 28 },
  count: { fontSize: 15, fontWeight: "600", color: COLOR.ink },
});
