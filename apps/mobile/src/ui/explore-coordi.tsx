import { BIG_VIEW, coordiCountLabel, EMPTY_COORDI, EXPLORE_LOAD_FAILED, GRID_VIEW, MORE_POSTS_FAILED } from "@nuno/feed";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { EXPLORE_STYLE_TAGS, findPosts, rereadPosts } from "../composition/explore";
import type { PostCard } from "../composition/feed";
import { FeedCard } from "./feed-card";
import { BigViewIcon, GridViewIcon } from "./line-icon";
import { LIST_LOADING, LoadFailed, LoadingMark, MoreLoadFailed } from "./load-failed";
import { pressedState } from "./pressed-state";
import { COLOR } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

const GRID_GAP = 2;
const SIDE = 16;
const BIG_GAP = 12;

/**
 * 탐색 「코디」: 스타일 칩(여러 개 켬, 하나라도 맞으면 보임), 「코디 N개」, 「격자 보기」 와 「크게 보기」, 게시물 목록.
 * 목록은 나에게 열린 게시물 모두(내 게시물 포함)이고 최근 순이다. 고른 보기는 이 화면 안에만 둔다.
 * 칩을 바꾸면 첫 쪽부터 받고, 화면이 다시 보이면(refresh) 지금까지 받은 쪽 수만큼 다시 받아 둘러보던 길이를 지킨다.
 */
export function ExploreCoordi({
  width,
  refresh,
  onRead,
  more,
  onPost,
  onAuthor,
}: {
  width: number;
  refresh: number;
  /** 다시 읽기가 끝나면 부른다. 읽지 못했으면 false 다 */
  onRead: (done: boolean) => void;
  more: number;
  onPost: (post: PostCard) => void;
  onAuthor: (userId: string, isMe: boolean) => void;
}) {
  const [chips, setChips] = useState<string[]>([]);
  const [view, setView] = useState<"grid" | "big">("grid");
  const [posts, setPosts] = useState<PostCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const cursor = useRef<string | null>(null);
  const loading = useRef(false);
  const ticket = useRef(0);
  const pages = useRef(1);
  const chipsKey = useRef("");
  /** 지금 보이는 목록을 받을 때 켜져 있던 칩. 아직 받은 목록이 없으면 null */
  const shownKey = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [moreFailed, setMoreFailed] = useState(false);

  useEffect(() => {
    const mine = ++ticket.current;
    const key = chips.join(",");
    if (key !== chipsKey.current) pages.current = 1;
    chipsKey.current = key;
    loading.current = true;
    void rereadPosts({ tags: chips }, pages.current).then((page) => {
      if (mine !== ticket.current) return;
      loading.current = false;
      setFailed(page === null);
      onRead(page !== null);
      // 같은 칩으로 다시 읽기가 실패하면 보던 목록을 그대로 둔다. 칩을 바꾼 뒤의 실패는 다른 목록이라 비운다.
      if (!page && shownKey.current === key) return;
      shownKey.current = page ? key : null;
      setMoreFailed(false);
      setPosts(page?.posts ?? []);
      setTotal(page?.total ?? 0);
      cursor.current = page?.nextCursor ?? null;
    });
  }, [refresh, chips, attempt]);

  const loadMore = () => {
    if (loading.current || !cursor.current) return;
    const mine = ticket.current;
    loading.current = true;
    void findPosts({ tags: chips, cursor: cursor.current }).then((page) => {
      if (mine !== ticket.current) return;
      loading.current = false;
      setMoreFailed(page === null);
      if (!page) return;
      cursor.current = page.nextCursor;
      pages.current += 1;
      setPosts((now) => {
        const known = new Set((now ?? []).map((post) => post.postId));
        return [...(now ?? []), ...page.posts.filter((post) => !known.has(post.postId))];
      });
    });
  };

  useEffect(() => {
    if (more > 0 && !moreFailed) loadMore();
    // 다음 쪽은 more 신호에만 붙인다.
  }, [more]);

  const retry = () => {
    shownKey.current = null;
    setPosts(null);
    setAttempt((now) => now + 1);
  };

  const toggle = (tag: string) =>
    setChips((now) => (now.includes(tag) ? now.filter((item) => item !== tag) : [...now, tag]));

  const cell = (width - GRID_GAP * 2) / 3;
  const bigWidth = (width - SIDE * 2 - BIG_GAP) / 2;

  return (
    <View testID="explore-coordi">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {EXPLORE_STYLE_TAGS.map((tag) => {
          const on = chips.includes(tag);
          return (
            <Pressable
              key={tag}
              role="checkbox"
              aria-checked={on}
              aria-label={tag}
              onPress={() => toggle(tag)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{tag}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.countRow}>
        <Text style={styles.count}>{coordiCountLabel(total)}</Text>
        <View style={styles.views}>
          {(
            [
              ["grid", GRID_VIEW],
              ["big", BIG_VIEW],
            ] as const
          ).map(([key, label]) => {
            const on = view === key;
            const Icon = key === "grid" ? GridViewIcon : BigViewIcon;
            return (
              <Pressable
                key={key}
                role="button"
                aria-label={label}
                {...pressedState(on)}
                hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                onPress={() => setView(key)}
                style={[styles.viewButton, on && styles.viewButtonOn]}
              >
                <Icon color={on ? COLOR.ink : COLOR.muted} />
              </Pressable>
            );
          })}
        </View>
      </View>
      {posts === null ? (
        <LoadingMark label={LIST_LOADING} />
      ) : posts.length === 0 && failed ? (
        <LoadFailed message={EXPLORE_LOAD_FAILED} onRetry={retry} />
      ) : posts.length === 0 ? (
        <Text style={styles.empty}>{EMPTY_COORDI}</Text>
      ) : view === "grid" ? (
        <View style={styles.grid}>
          {posts.map((post) => (
            <Pressable
              key={post.postId}
              role="button"
              aria-label={`${post.title} 게시물 보기`}
              onPress={() => onPost(post)}
              style={{ width: cell, height: (cell * 4) / 3 }}
            >
              <ServerPhoto uri={post.imageUrl} resizeMode="cover" style={styles.fill} />
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={styles.big}>
          {posts.map((post) => (
            <FeedCard
              key={post.postId}
              post={post}
              width={bigWidth}
              aspectRatio={4 / 5}
              titleFirst
              onOpen={() => onPost(post)}
              onAuthor={() => onAuthor(post.author.userId, post.author.isMe)}
            />
          ))}
        </View>
      )}
      {moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={loadMore} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 10,
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
    borderWidth: 1,
    borderColor: COLOR.neutral,
  },
  chipOn: { backgroundColor: COLOR.ink, borderColor: COLOR.ink },
  chipLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
  chipLabelOn: { color: "#fff" },
  countRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
  },
  count: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  views: { flexDirection: "row", gap: 4 },
  viewButton: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  viewButtonOn: { backgroundColor: COLOR.neutral },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GRID_GAP },
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  big: { flexDirection: "row", flexWrap: "wrap", gap: BIG_GAP, rowGap: 16, paddingHorizontal: SIDE },
  empty: { marginTop: 32, textAlign: "center", fontSize: 14, color: COLOR.sub },
});
