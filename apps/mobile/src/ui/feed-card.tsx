import { Pressable, StyleSheet, View } from "react-native";
import { setPostLiked, setPostSaved, type PostCard } from "../composition/feed";
import { BookmarkButton } from "./bookmark-button";
import { InitialAvatar } from "./initial-avatar";
import { LikeButton } from "./like-button";
import { COLOR } from "./theme";
import { useDoubleTap, useLike } from "./use-post-like";
import { useSave } from "./use-post-save";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/**
 * 피드 카드: 사진(기본 3:4), 아래 작성자 이름 첫 글자 원과 이름, 오른쪽 하트와 좋아요 수, 그 오른쪽 북마크(수 없음), 제목.
 * 탐색 카드(titleFirst)는 사진 비율 4:5 이고 와이어프레임 「탐색 추천」 처럼 제목이 작성자 줄 위에 온다.
 * 사진을 한 번 누르면 게시물 상세, 두 번 누르면 좋아요(켜기만)다. 이름을 누르면 작성자 프로필이다.
 */
export function FeedCard({
  post,
  width,
  onOpen,
  onAuthor,
  aspectRatio = 3 / 4,
  titleFirst = false,
}: {
  post: PostCard;
  width: number;
  onOpen: () => void;
  onAuthor: () => void;
  /** 사진 폭 / 높이 */
  aspectRatio?: number;
  titleFirst?: boolean;
}) {
  const like = useLike({ liked: post.liked, likeCount: post.likeCount }, post, (liked) =>
    setPostLiked(post.postId, liked),
  );
  const save = useSave({ saved: post.saved, saveCount: post.saveCount }, post, (saved) =>
    setPostSaved(post.postId, saved),
  );
  const pressPhoto = useDoubleTap(onOpen, like.likeByDoubleTap);
  const title = (
    <Text style={[styles.title, titleFirst && styles.titleFirst]} numberOfLines={1}>
      {post.title}
    </Text>
  );
  return (
    <View testID="feed-card" style={{ width }}>
      <Pressable
        role="button"
        aria-label={`${post.title} 게시물 보기`}
        onPress={pressPhoto}
        style={[styles.photo, { aspectRatio }]}
      >
        <ServerPhoto uri={post.imageUrl} resizeMode="cover" style={styles.fill} />
      </Pressable>
      {titleFirst ? title : null}
      <View style={[styles.meta, titleFirst && styles.metaAfterTitle]}>
        <Pressable
          role="button"
          aria-label={`${post.author.name} 프로필 보기`}
          hitSlop={{ top: 6, bottom: 6 }}
          onPress={onAuthor}
          style={styles.author}
        >
          <InitialAvatar name={post.author.name} size={22} />
          <Text style={styles.authorName} numberOfLines={1}>
            {post.author.name}
          </Text>
        </Pressable>
        <LikeButton
          liked={like.state.liked}
          count={like.state.likeCount}
          onPress={like.toggle}
          label={post.title}
          hole={COLOR.canvas}
          size={18}
        />
        <BookmarkButton saved={save.state.saved} onPress={save.toggle} label={post.title} hole={COLOR.canvas} />
      </View>
      {titleFirst ? null : title}
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: 12, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
  meta: { flexDirection: "row", alignItems: "center", marginTop: 8, gap: 6 },
  author: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  authorName: { flexShrink: 1, fontSize: 13, fontWeight: "600", color: COLOR.ink },
  title: { marginTop: 4, fontSize: 14, color: COLOR.ink },
  titleFirst: { marginTop: 8, height: 20, lineHeight: 20, fontWeight: "600" },
  metaAfterTitle: { marginTop: 2 },
});
