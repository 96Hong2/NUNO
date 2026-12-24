import { EMPTY_RECOMMENDED, EXPLORE_LOAD_FAILED, MORE_POSTS_FAILED, placeInColumns } from "@nuno/feed";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  loadRecommended,
  recommendedKey,
  rereadRecommended,
  type ExploreLook,
  type RecommendedItem,
} from "../composition/explore";
import type { PostCard } from "../composition/feed";
import { EXPLORE_CARD_TEXT, ExploreLookCard } from "./explore-look-card";
import { FeedCard } from "./feed-card";
import { LIST_LOADING, LoadFailed, LoadingMark, MoreLoadFailed } from "./load-failed";
import { COLOR } from "./theme";
import { Text } from "./text";

const GAP = 12;
const SIDE = 16;
const POST_RATIO = 4 / 5;
const LOOK_RATIO = 3 / 4;

/**
 * 탐색 「추천」: 인기 게시물 둘마다 트윈 룩 하나를 섞은 2열 카드. 카드는 지금 더 짧은 열에 놓는다.
 * 카드는 받은 순서대로 그리고 자리만 열에 맞춰 옮긴다. 그래서 읽는 순서(접근성 순서)가 받은 순서다.
 * refresh 가 바뀌면(화면이 다시 보이면) 지금까지 받은 쪽 수만큼 첫 쪽부터 다시 받아 바꾼다. 숨기거나 차단한 카드는
 * 빠지고 내려 둔 길이와 스크롤 자리는 남는다. more 가 바뀌면 다음 쪽을 붙인다. 다음 쪽을 못 받으면 더 부르지 않는다.
 */
export function ExploreRecommended({
  width,
  refresh,
  onRead,
  more,
  onPost,
  onLook,
  onAuthor,
}: {
  width: number;
  refresh: number;
  /** 다시 읽기가 끝나면 부른다. 읽지 못했으면 false 다 */
  onRead: (done: boolean) => void;
  more: number;
  onPost: (post: PostCard) => void;
  onLook: (look: ExploreLook) => void;
  onAuthor: (userId: string, isMe: boolean) => void;
}) {
  const [items, setItems] = useState<RecommendedItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [moreFailed, setMoreFailed] = useState(false);
  const cursor = useRef<string | null>(null);
  const loading = useRef(false);
  const ticket = useRef(0);
  const pages = useRef(1);

  useEffect(() => {
    const mine = ++ticket.current;
    loading.current = true;
    void rereadRecommended(pages.current).then((page) => {
      if (mine !== ticket.current) return;
      loading.current = false;
      setFailed(page === null);
      onRead(page !== null);
      // 다시 읽기가 실패하면 보던 카드와 이어 받을 자리를 그대로 둔다.
      if (!page) {
        setItems((now) => now ?? []);
        return;
      }
      setItems(page.items);
      setMoreFailed(false);
      cursor.current = page.nextCursor;
    });
  }, [refresh, attempt]);

  const loadMore = () => {
    if (loading.current || !cursor.current || items === null) return;
    const mine = ticket.current;
    loading.current = true;
    void loadRecommended(cursor.current, new Set(items.map(recommendedKey))).then((page) => {
      if (mine !== ticket.current) return;
      loading.current = false;
      setMoreFailed(page === null);
      if (!page) return;
      cursor.current = page.nextCursor;
      pages.current += 1;
      setItems((now) => [...(now ?? []), ...page.items]);
    });
  };

  useEffect(() => {
    if (more > 0 && !moreFailed) loadMore();
    // 다음 쪽은 more 신호에만 붙인다.
  }, [more]);

  if (items === null) return <LoadingMark label={LIST_LOADING} />;
  if (items.length === 0 && failed) {
    const retry = () => {
      setItems(null);
      setAttempt((now) => now + 1);
    };
    return <LoadFailed message={EXPLORE_LOAD_FAILED} onRetry={retry} />;
  }
  if (items.length === 0) return <Text style={styles.empty}>{EMPTY_RECOMMENDED}</Text>;

  const cardWidth = (width - SIDE * 2 - GAP) / 2;
  const heights = items.map(
    (item) => cardWidth / (item.kind === "post" ? POST_RATIO : LOOK_RATIO) + EXPLORE_CARD_TEXT + GAP + 8,
  );
  const columns = placeInColumns(heights);
  const tops = [0, 0];
  const placed = items.map((item, index) => {
    const column = columns[index] ?? 0;
    const top = tops[column] ?? 0;
    tops[column] = top + (heights[index] ?? 0);
    return { item, left: SIDE + column * (cardWidth + GAP), top };
  });

  return (
    <>
      <View testID="explore-recommended" style={[styles.board, { height: Math.max(...tops) + 8 }]}>
        {placed.map(({ item, left, top }) => (
          <View key={recommendedKey(item)} style={[styles.slot, { left, top }]}>
            {item.kind === "post" ? (
              <FeedCard
                post={item.post}
                width={cardWidth}
                aspectRatio={POST_RATIO}
                titleFirst
                onOpen={() => onPost(item.post)}
                onAuthor={() => onAuthor(item.post.author.userId, item.post.author.isMe)}
              />
            ) : (
              <ExploreLookCard
                look={item.look}
                width={cardWidth}
                onOpen={() => onLook(item.look)}
                onAuthor={() => onAuthor(item.look.ownerId, false)}
              />
            )}
          </View>
        ))}
      </View>
      {moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={loadMore} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  board: { position: "relative", marginTop: 16 },
  slot: { position: "absolute" },
  empty: { marginTop: 32, textAlign: "center", fontSize: 14, color: COLOR.sub },
});
