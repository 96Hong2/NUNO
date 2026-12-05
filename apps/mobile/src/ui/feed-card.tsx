import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import type { PostCard } from "../composition/feed";
import { InitialAvatar } from "./initial-avatar";
import { COLOR } from "./theme";

/**
 * 피드 카드: 사진(3:4, 「AI 생성」), 아래 작성자 이름 첫 글자 원과 이름, 제목.
 * 사진을 누르면 게시물 상세, 이름을 누르면 작성자 프로필이다. 하트와 북마크 자리는 뒤 Task 가 footerAccessory 로 꽂는다.
 */
export function FeedCard({
  post,
  width,
  onOpen,
  onAuthor,
  footerAccessory,
}: {
  post: PostCard;
  width: number;
  onOpen: () => void;
  onAuthor: () => void;
  footerAccessory?: ReactNode;
}) {
  return (
    <View testID="feed-card" style={{ width }}>
      <Pressable role="button" aria-label={`${post.title} 게시물 보기`} onPress={onOpen} style={styles.photo}>
        <Image source={{ uri: post.imageUrl }} resizeMode="cover" style={styles.fill} />
        <View style={styles.aiBadge} pointerEvents="none">
          <Text style={styles.aiLabel}>AI 생성</Text>
        </View>
      </Pressable>
      <View style={styles.meta}>
        <Pressable
          role="button"
          aria-label={`${post.author.name} 프로필 보기`}
          onPress={onAuthor}
          style={styles.author}
        >
          <InitialAvatar name={post.author.name} size={22} />
          <Text style={styles.authorName} numberOfLines={1}>
            {post.author.name}
          </Text>
        </Pressable>
        {footerAccessory}
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {post.title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: 12, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
  aiBadge: {
    position: "absolute",
    top: 8,
    left: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  aiLabel: { color: "#fff", fontSize: 10, fontWeight: "700" },
  meta: { flexDirection: "row", alignItems: "center", marginTop: 8, gap: 6 },
  author: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  authorName: { flexShrink: 1, fontSize: 13, fontWeight: "600", color: COLOR.ink },
  title: { marginTop: 4, fontSize: 14, color: COLOR.ink },
});
