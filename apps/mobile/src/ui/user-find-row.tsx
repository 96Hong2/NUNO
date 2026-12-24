import { RECENT_POST_THUMB } from "@nuno/feed";
import { userFindMeta, visibleTags } from "@nuno/social";
import { Pressable, StyleSheet, View } from "react-native";
import type { UserFindRow as Row } from "../composition/explore";
import { FollowButton } from "./follow-button";
import { InitialAvatar } from "./initial-avatar";
import { COLOR } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/**
 * 유저 찾기 줄: 이름 첫 글자 원, 이름, 「팔로워 N명」 또는 「겹치는 해시태그 N개」, 해시태그 셋(맞은 것은 굵게, 넘치면 「+N」),
 * 최근 코디 작은 사진, 「팔로우」 / 「팔로잉」. 줄을 누르면 프로필, 작은 사진을 누르면 그 게시물이다.
 */
export function UserFindRow({
  row,
  similar,
  matched,
  busy,
  onOpen,
  onPost,
  onFollow,
}: {
  row: Row;
  similar: boolean;
  matched: (tag: string) => boolean;
  busy: boolean;
  onOpen: () => void;
  onPost: (postId: string) => void;
  onFollow: () => void;
}) {
  const tags = visibleTags(row.styleTags, matched);
  return (
    <View testID="user-find-row" style={styles.row}>
      <Pressable role="button" aria-label={`${row.name} 프로필 보기`} onPress={onOpen} style={styles.main}>
        <InitialAvatar name={row.name} size={44} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {row.name}
          </Text>
          <Text style={styles.meta}>{userFindMeta(row, similar)}</Text>
          {tags.shown.length > 0 ? (
            <Text style={styles.tags} numberOfLines={1}>
              {tags.shown.map((tag, index) => (
                <Text key={tag} style={matched(tag) ? styles.tagOn : undefined}>
                  {index > 0 ? "  " : ""}#{tag}
                </Text>
              ))}
              {tags.more > 0 ? `  +${tags.more}` : ""}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {row.latestPost ? (
        <Pressable
          role="button"
          aria-label={`${row.name} ${RECENT_POST_THUMB}`}
          onPress={() => row.latestPost && onPost(row.latestPost.postId)}
          style={styles.thumb}
        >
          <ServerPhoto uri={row.latestPost.imageUrl} resizeMode="cover" style={styles.fill} />
        </Pressable>
      ) : null}
      <FollowButton following={row.following} variant="outline" busy={busy} name={row.name} onPress={onFollow} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  main: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  meta: { fontSize: 12, color: COLOR.sub },
  tags: { fontSize: 12, color: COLOR.sub },
  tagOn: { fontWeight: "700", color: COLOR.ink },
  thumb: { width: 36, height: 48, borderRadius: 4, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
});
