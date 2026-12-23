import { hashtagLine } from "@nuno/feed";
import { Platform, type StyleProp, type TextStyle } from "react-native";
import { Text } from "./text";

/**
 * 아이폰은 「#」 과 태그 글자 사이에서도 줄을 바꿔, 줄 끝에 「#」 만 남는다.
 * 둘 사이에 줄을 바꾸지 말라는 보이지 않는 글자(U+2060)를 넣는다. 웹은 어절 단위로만 바꿔 넣지 않아도 된다.
 */
const JOINED_HASH = Platform.OS === "web" ? "#" : "#\u2060";

/** 해시태그 여러 개를 이어 쓴 글. 여러 줄로 넘어갈 수 있는 자리에 쓴다 */
export function HashtagText({ tags, style }: { tags: readonly string[]; style?: StyleProp<TextStyle> }) {
  const line = hashtagLine(tags);
  return (
    <Text style={style} aria-label={line}>
      {line.replaceAll("#", JOINED_HASH)}
    </Text>
  );
}
