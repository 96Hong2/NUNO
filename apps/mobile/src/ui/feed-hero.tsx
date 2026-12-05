import { HERO_INTERVAL_MS, HERO_PAUSE_MS, heroNext, heroPageLabel } from "@nuno/feed";
import { useEffect, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import type { PostCard } from "../composition/feed";
import { COLOR } from "./theme";

/**
 * 홈 피드 큰 판: 화면 너비 사진, 오른쪽 위 「2/5」, 왼쪽 아래 제목과 작성자 이름.
 * 4초마다 다음 장으로 넘어가고, 손으로 밀면 6초 멈춘다. 누르면 그 게시물이 열린다.
 */
export function FeedHero({
  posts,
  width,
  onOpen,
}: {
  posts: readonly PostCard[];
  width: number;
  onOpen: (post: PostCard) => void;
}) {
  const [index, setIndex] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  const pausedUntil = useRef(0);
  const count = posts.length;
  const height = Math.round((width * 4) / 5);

  // 목록이 바뀌어 장 수가 줄면 처음으로 돌아간다.
  useEffect(() => {
    setIndex((current) => (current < count ? current : 0));
  }, [count]);

  useEffect(() => {
    if (count <= 1 || width <= 0) return;
    const timer = setInterval(() => {
      if (Date.now() < pausedUntil.current) return;
      setIndex((current) => {
        const next = heroNext(current, count);
        scroll.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, HERO_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [count, width]);

  const onSettle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width));
    setIndex(Math.min(Math.max(page, 0), count - 1));
  };

  if (count === 0 || width <= 0) return null;
  const current = posts[index] ?? posts[0];
  return (
    <View testID="feed-hero" style={{ width, height }}>
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => {
          pausedUntil.current = Date.now() + HERO_PAUSE_MS;
        }}
        onMomentumScrollEnd={onSettle}
        onScrollEndDrag={onSettle}
        scrollEventThrottle={16}
      >
        {posts.map((post) => (
          <Pressable
            key={post.postId}
            role="button"
            aria-label={`${post.title} 게시물 보기`}
            onPress={() => onOpen(post)}
            style={{ width, height }}
          >
            <Image source={{ uri: post.imageUrl }} resizeMode="cover" style={styles.fill} />
          </Pressable>
        ))}
      </ScrollView>
      <View style={styles.aiBadge} pointerEvents="none">
        <Text style={styles.aiLabel}>AI 생성</Text>
      </View>
      <View style={styles.page} pointerEvents="none">
        <Text testID="feed-hero-page" style={styles.pageLabel}>
          {heroPageLabel(index, count)}
        </Text>
      </View>
      {current ? (
        <View style={styles.caption} pointerEvents="none">
          <Text style={styles.title} numberOfLines={1}>
            {current.title}
          </Text>
          <Text style={styles.author} numberOfLines={1}>
            {current.author.name}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  aiBadge: {
    position: "absolute",
    top: 14,
    left: 16,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  aiLabel: { color: "#fff", fontSize: 11, fontWeight: "700" },
  page: {
    position: "absolute",
    top: 14,
    right: 16,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(21,19,20,0.35)",
  },
  pageLabel: { color: "#fff", fontSize: 12, fontWeight: "700" },
  caption: { position: "absolute", left: 16, right: 16, bottom: 16, gap: 2 },
  title: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowRadius: 6,
  },
  author: { color: "#fff", fontSize: 13, textShadowColor: "rgba(0,0,0,0.45)", textShadowRadius: 6 },
});
