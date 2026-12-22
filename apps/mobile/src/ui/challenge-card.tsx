import {
  CHALLENGE_JOIN,
  challengeHeadline,
  challengeJoinedText,
} from "@nuno/feed";
import { Pressable, StyleSheet, View, type ColorValue } from "react-native";
import type { WeeklyChallenge } from "../composition/challenge";
import { COLOR } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/** 와이어프레임 카드 바탕(--card) */
const CARD = "#F6F5F3";

/**
 * 홈 피드의 이번 주 챌린지 카드. 첫 줄은 깃발과 「이번 주 챌린지: <제목>」, 둘째 줄은 작은 사진과 참여한 사람 수,
 * 오른쪽 「참여하기」 다. 작은 사진을 누르면 그 게시물 상세가 열려 신고, 숨기기, 차단 메뉴에 닿는다.
 */
export function ChallengeCard({
  challenge,
  onJoin,
  onOpenPost,
}: {
  challenge: WeeklyChallenge;
  onJoin: () => void;
  onOpenPost: (postId: string) => void;
}) {
  return (
    <View testID="challenge-card" style={styles.card}>
      <View style={styles.headline}>
        <FlagIcon color={COLOR.ink} size={20} />
        <Text style={styles.title} numberOfLines={1}>
          {challengeHeadline(challenge.title)}
        </Text>
      </View>
      <View style={styles.bottom}>
        <View style={styles.left}>
          {challenge.posts.length > 0 ? (
            <View style={styles.thumbs}>
              {challenge.posts.map((post, index) => (
                <Pressable
                  key={post.postId}
                  testID={`challenge-photo-${post.postId}`}
                  role="button"
                  aria-label={`챌린지 게시물 ${index + 1} 보기`}
                  onPress={() => onOpenPost(post.postId)}
                  style={styles.thumb}
                >
                  <ServerPhoto uri={post.imageUrl} resizeMode="cover" style={styles.fill} />
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text style={styles.joined}>{challengeJoinedText(challenge.joinedCount)}</Text>
        </View>
        <Pressable role="button" onPress={onJoin} style={styles.join}>
          <Text style={styles.joinLabel}>{CHALLENGE_JOIN}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** 코디 무대 왼쪽 위의 흰 둥근 칩 「<제목>」. 참여한 동안만 붙는다 */
export function ChallengeChip({ title }: { title: string }) {
  return (
    <View testID="challenge-chip" style={styles.chip}>
      <Text style={styles.chipLabel} numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

/** 깃발(선 굵기 2). 그림 라이브러리 없이 View 테두리로 그린다 */
export function FlagIcon({ color, size = 22 }: { color: ColorValue; size?: number }) {
  const unit = size / 24;
  const stroke = Math.max(1.5, 2 * unit);
  return (
    <View style={{ width: size, height: size }} aria-hidden>
      <View
        style={{
          position: "absolute",
          left: 4 * unit,
          top: 3 * unit,
          width: stroke,
          height: 18 * unit,
          borderRadius: stroke,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 4 * unit,
          top: 3 * unit,
          width: 16 * unit,
          height: 12 * unit,
          borderWidth: stroke,
          borderLeftWidth: 0,
          borderTopRightRadius: 4 * unit,
          borderBottomRightRadius: 4 * unit,
          borderColor: color,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: "100%", backgroundColor: CARD, borderRadius: 16, padding: 14, gap: 10 },
  headline: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 },
  title: { flexShrink: 1, fontSize: 15, fontWeight: "600", lineHeight: 20, color: COLOR.ink },
  bottom: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  left: { flex: 1, minWidth: 0, gap: 8 },
  thumbs: { flexDirection: "row", gap: 4 },
  thumb: { width: 40, aspectRatio: 3 / 4, borderRadius: 6, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
  joined: { fontSize: 12, color: COLOR.sub },
  join: {
    height: 34,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLOR.ink,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  joinLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
  chip: {
    height: 26,
    maxWidth: 160,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: COLOR.surface,
    justifyContent: "center",
    alignSelf: "flex-start",
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  chipLabel: { fontSize: 12, fontWeight: "600", color: COLOR.ink },
});
