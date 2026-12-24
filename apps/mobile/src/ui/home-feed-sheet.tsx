import {
  challengeSlot,
  emptyFeedText,
  EXPLORE_LOAD_FAILED,
  FOLLOWING_EMPTY_ACTION,
  HERO_SIZE,
  type FeedTab,
  MORE_POSTS_FAILED,
} from "@nuno/feed";
import { marketNewItems, type MarketItem } from "@nuno/market";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { WeeklyChallenge } from "../composition/challenge";
import { loadFeed, loadStories, rereadPages, type FeedStory, type PostCard } from "../composition/feed";
import { isDefaultItem, loadMarket } from "../composition/market";
import { ChallengeCard } from "./challenge-card";
import { FeedCard } from "./feed-card";
import { FeedHero, feedHeroHeight } from "./feed-hero";
import { FeedStoryRow } from "./feed-story-row";
import { HomeMarketRow } from "./home-market-row";
import { LIST_LOADING, LoadFailed, LoadingMark, MoreLoadFailed } from "./load-failed";
import { OverlaySheet } from "./overlay-sheet";
import { COLOR } from "./theme";
import { Text } from "./text";
import { useShownEffect } from "./use-shown-effect";

const SIDE = 16;
const GAP = 12;

interface TabState {
  posts: PostCard[];
  nextCursor: string | null;
  loaded: boolean;
  failed: boolean;
  /** 다음 쪽을 받지 못했다. 안내 줄이 떠 있는 동안 스크롤로는 다시 부르지 않는다 */
  moreFailed: boolean;
}

const EMPTY: TabState = { posts: [], nextCursor: null, loaded: false, failed: false, moreFailed: false };

/**
 * 2차 출시 홈 시트의 「추천」, 「팔로잉」 내용. 큰 판, 얼굴 줄, 2열 카드 차례다.
 * 이번 주 챌린지가 있으면 넷째 카드 뒤(넷보다 적으면 맨 뒤, 하나도 없으면 빈 상태 글 위)에 두 칸 폭 카드를 끼운다.
 * 「추천」 은 그 카드 아래(챌린지가 없으면 그 자리)에 「트윈 마켓 새 상품」 줄을 둔다. 트윈 마켓이 열렸고 고를 상품이 있을 때만이다.
 * 화면이 보일 때마다 첫 쪽을 다시 읽고(그림 주소 기한), endSignal 이 바뀌면 다음 쪽을 붙인다.
 */
export function HomeFeedSheet({
  tab,
  width,
  twinKey,
  hair,
  endSignal,
  reloadSignal,
  onMine,
  challenge,
  onJoinChallenge,
  marketOn,
}: {
  tab: FeedTab;
  width: number;
  twinKey: PresetTwinKey | null;
  hair?: TwinParams["hair"];
  /** 홈 스크롤이 끝에 닿을 때마다 바뀐다 */
  endSignal: number;
  /** 게시물을 올리고 돌아왔을 때처럼 첫 쪽을 다시 읽어야 할 때 바뀐다 */
  reloadSignal: number;
  onMine: () => void;
  challenge: WeeklyChallenge | null;
  onJoinChallenge: () => void;
  /** 트윈 마켓 스위치가 켜졌는지. 꺼지면 「트윈 마켓 새 상품」 줄이 없다 */
  marketOn: boolean;
}) {
  const router = useRouter();
  const [tabs, setTabs] = useState<Record<FeedTab, TabState>>({ recommended: EMPTY, following: EMPTY });
  const [stories, setStories] = useState<FeedStory[]>([]);
  const loadingMore = useRef(false);
  const shown = useRef(tabs);
  shown.current = tabs;
  /** 칸마다 받은 쪽 수. 게시물을 보고 돌아올 때 그만큼 다시 받아 보던 자리를 지킨다 */
  const pages = useRef<Record<FeedTab, number>>({ recommended: 1, following: 1 });
  // 마켓 상품 목록. 받지 못했거나 마켓이 닫혔으면 null 이고 줄을 그리지 않는다.
  const [marketItems, setMarketItems] = useState<MarketItem[] | null>(null);

  const loadMarketRow = useCallback(() => {
    if (!marketOn) {
      setMarketItems(null);
      return;
    }
    loadMarket().then(
      (market) => setMarketItems(market && market !== "closed" ? market.items : null),
      () => setMarketItems(null),
    );
  }, [marketOn]);

  const reread = useCallback(async (which: FeedTab): Promise<void> => {
    const wanted = pages.current[which];
    const page = await rereadPages((cursor) => loadFeed(which, cursor), wanted);
    // 다시 받는 사이 아래로 내려 다음 쪽이 붙었거나 맨 위로 되돌렸다. 바뀐 길이로 다시 받는다.
    if (page && pages.current[which] !== wanted) return reread(which);
    setTabs((current) => ({
      ...current,
      [which]: page
        ? { posts: page.posts, nextCursor: page.nextCursor, loaded: true, failed: false, moreFailed: false }
        : { ...current[which], loaded: true, failed: true },
    }));
  }, []);
  const loadFirst = useCallback(
    (which: FeedTab) => {
      pages.current[which] = 1;
      void reread(which);
    },
    [reread],
  );

  useShownEffect(
    useCallback(() => {
      void reread(tab);
      void loadStories().then(setStories);
    }, [tab, reread]),
  );
  useShownEffect(loadMarketRow);

  const retry = () => {
    setTabs((current) => ({ ...current, [tab]: EMPTY }));
    loadFirst(tab);
    void loadStories().then(setStories);
  };

  useEffect(() => {
    if (reloadSignal > 0) {
      loadFirst(tab);
      loadMarketRow();
    }
    // 탭이 바뀔 때는 위 화면 보임 효과가 읽는다.
  }, [reloadSignal]);

  const loadMore = () => {
    const state = tabs[tab];
    if (!state.nextCursor || loadingMore.current) return;
    loadingMore.current = true;
    const cursor = state.nextCursor;
    void loadFeed(tab, cursor)
      .then((page) => {
        // 그사이 목록을 다시 읽었으면 붙이지 않는다.
        if (shown.current[tab].nextCursor !== cursor) return;
        if (!page) {
          setTabs((current) => ({ ...current, [tab]: { ...current[tab], moreFailed: true } }));
          return;
        }
        pages.current[tab] += 1;
        setTabs((current) => {
          const now = current[tab];
          const known = new Set(now.posts.map((post) => post.postId));
          return {
            ...current,
            [tab]: {
              ...now,
              posts: [...now.posts, ...page.posts.filter((post) => !known.has(post.postId))],
              nextCursor: page.nextCursor,
              moreFailed: false,
            },
          };
        });
      })
      .finally(() => {
        loadingMore.current = false;
      });
  };

  useEffect(() => {
    if (endSignal > 0 && !tabs[tab].moreFailed) loadMore();
    // 끝에 닿은 신호에만 반응한다.
  }, [endSignal]);

  const state = tabs[tab];
  const open = (postId: string) => router.push({ pathname: "/post/[postId]", params: { postId } });
  const openAuthor = (post: PostCard) =>
    post.author.isMe
      ? router.navigate("/my")
      : router.push({ pathname: "/user/[userId]", params: { userId: post.author.userId } });
  const cardWidth = Math.max(0, (width - SIDE * 2 - GAP) / 2);
  const slot = challengeSlot(state.posts.length);
  const marketPicks =
    tab === "recommended" && marketItems && twinKey
      ? marketNewItems(marketItems, (item) => isDefaultItem(item, twinKey))
      : [];
  const marketRow =
    marketPicks.length > 0 && twinKey ? (
      <HomeMarketRow items={marketPicks} twinKey={twinKey} hair={hair} width={width - SIDE * 2} />
    ) : null;
  const promoBlock =
    challenge || marketRow ? (
      <View style={styles.promo}>
        {challenge ? <ChallengeCard challenge={challenge} onJoin={onJoinChallenge} onOpenPost={open} /> : null}
        {marketRow}
      </View>
    ) : null;

  return (
    <View testID={`home-feed-${tab}`}>
      {state.loaded ? (
        <FeedHero posts={state.posts.slice(0, HERO_SIZE)} width={width} onOpen={(post) => open(post.postId)} />
      ) : (
        // 큰 판이 올 자리를 비워 둔다. 비워 두지 않으면 피드가 도착할 때 아래 줄이 밀려 누르던 것이 빗나간다.
        <View style={[styles.heroSpace, { height: feedHeroHeight(width) }]}>
          <LoadingMark label={LIST_LOADING} />
        </View>
      )}
      <FeedStoryRow
        twinKey={twinKey}
        hair={hair}
        stories={stories}
        onMine={onMine}
        onOpen={(story) => open(story.postId)}
      />
      {state.loaded && state.failed && state.posts.length === 0 ? (
        <LoadFailed message={EXPLORE_LOAD_FAILED} onRetry={retry} />
      ) : null}
      {state.loaded && state.posts.length === 0 && promoBlock ? (
        <View style={styles.wide}>{promoBlock}</View>
      ) : null}
      {state.loaded && !state.failed && state.posts.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.empty}>{emptyFeedText(tab)}</Text>
          {tab === "recommended" ? (
            <Pressable role="button" onPress={() => router.push("/post/new")} style={styles.emptyButton}>
              <Text style={styles.emptyButtonLabel}>게시물 올리기</Text>
            </Pressable>
          ) : (
            <Pressable
              role="button"
              onPress={() =>
                router.navigate({ pathname: "/explore", params: { tab: "users", n: String(Date.now()) } })
              }
              style={styles.findButton}
            >
              <Text style={styles.findButtonLabel}>{FOLLOWING_EMPTY_ACTION}</Text>
            </Pressable>
          )}
        </View>
      ) : null}
      <View style={styles.grid}>
        {state.posts.flatMap((post, index) => {
          const card = (
            <FeedCard
              key={post.postId}
              post={post}
              width={cardWidth}
              onOpen={() => open(post.postId)}
              onAuthor={() => openAuthor(post)}
            />
          );
          return index + 1 === slot && promoBlock
            ? [card, <View key="promo" style={styles.wideCell}>{promoBlock}</View>]
            : [card];
        })}
      </View>
      {state.moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={loadMore} /> : null}
    </View>
  );
}

/** 「내 룩북」 을 누르면 여는 두 줄 메뉴. 「룩북 만들기」 는 피팅룸 「코디」 로 간다 */
export function FeedMineMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const go = (path: "/post/new" | "/fitting/coordi") => {
    onClose();
    if (path === "/post/new") router.push(path);
    else router.navigate(path);
  };
  return (
    <OverlaySheet visible={visible} title="내 룩북" onClose={onClose}>
      <Pressable role="button" onPress={() => go("/post/new")} style={styles.menuRow}>
        <Text style={styles.menuLabel}>게시물 올리기</Text>
      </Pressable>
      <Pressable role="button" onPress={() => go("/fitting/coordi")} style={styles.menuRow}>
        <Text style={styles.menuLabel}>룩북 만들기</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  heroSpace: { justifyContent: "center", backgroundColor: COLOR.stage },
  grid: { paddingHorizontal: SIDE, flexDirection: "row", flexWrap: "wrap", columnGap: GAP, rowGap: 20 },
  wide: { paddingHorizontal: SIDE, paddingTop: 8 },
  wideCell: { width: "100%" },
  emptyBox: { alignItems: "center", gap: 12, paddingVertical: 24 },
  empty: { fontSize: 14, color: COLOR.sub, textAlign: "center", paddingHorizontal: SIDE, paddingVertical: 12 },
  emptyButton: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLOR.ink,
  },
  emptyButtonLabel: { fontSize: 14, fontWeight: "700", color: "#fff" },
  // 빈 「팔로잉」 의 「유저 찾아보기」 는 회색 바탕이다(와이어프레임 「S02 홈」).
  findButton: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
  },
  findButtonLabel: { fontSize: 14, fontWeight: "600", color: COLOR.ink },
  promo: { gap: 12 },
  menuRow: { paddingVertical: 14 },
  menuLabel: { fontSize: 16, fontWeight: "600", color: COLOR.ink },
});
