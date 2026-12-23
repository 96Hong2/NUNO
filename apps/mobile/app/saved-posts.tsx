import {
  SAVED_EMPTY,
  SAVED_LOAD_FAILED,
  SAVED_POSTS_CLOSED,
  SAVED_POSTS_TITLE,
  SAVED_RELOAD,
  SAVED_TABS,
  savedTabLabel,
  TRIED_EMPTY,
  TRIED_REWORN,
  type SavedTab,
  MORE_POSTS_FAILED,
} from "@nuno/feed";
import { outfitTitle, refKey, type OutfitPiece, type RecentOutfit } from "@nuno/outfit";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadMarkedPosts, rereadPages, type PostCard } from "../src/composition/feed";
import { loadTriedOutfits, rewearTriedOutfit } from "../src/composition/outfit";
import { loadClosetImages } from "../src/composition/wardrobe";
import { buildCatalog, type CatalogItem } from "../src/ui/coordi-catalog";
import { BackIcon } from "../src/ui/line-icon";
import { RecentOutfitPicture } from "../src/ui/recent-outfit-picture";
import { Spinner } from "../src/ui/spinner";
import { COLOR, SIZE, SPACE } from "../src/ui/theme";
import { useFeedOn } from "../src/ui/use-feed-on";
import { MoreLoadFailed } from "../src/ui/load-failed";
import { ServerPhoto } from "../src/ui/server-photo";
import { Text } from "../src/ui/text";
import { usePullRefresh } from "../src/ui/use-pull-refresh";
import { useShownEffect } from "../src/ui/use-shown-effect";

type PostKind = "liked" | "saved";

interface PostList {
  status: "loading" | "ready" | "failed";
  posts: PostCard[];
  total: number | null;
  nextCursor: string | null;
  /** 다음 쪽을 읽는 중 */
  more: boolean;
  /** 다음 쪽을 받지 못했다 */
  moreFailed: boolean;
}

const EMPTY_LIST: PostList = { status: "loading", posts: [], total: null, nextCursor: null, more: false, moreFailed: false };

interface Tried {
  twinKey: string;
  recents: RecentOutfit[];
  catalog: ReadonlyMap<string, CatalogItem>;
}

const COLUMNS = 3;
const GAP = 4;

// 「저장」(마이 「게시물 저장」 에서 연다, 2차 출시). 머리 줄 ‹ 와 왼쪽 제목 「저장」, 탭 「좋아요 N」, 「저장 N」, 「입혀 본 코디 N」.
// 「좋아요」, 「저장」 은 내가 좋아요하거나 저장한 게시물 사진 3열 격자이고 누르면 게시물 상세다.
// 「입혀 본 코디」 는 대표 트윈의 최근 코디이고 누르면 그 코디를 다시 입혀 「코디」 무대로 간다.
// 화면에 돌아올 때마다 다시 읽는다. 피드가 닫혔으면(1차 출시 범위, 로그인 전, 스위치 꺼짐) 닫힘 글만 보인다.
export default function SavedPostsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width;
  const feedOn = useFeedOn();
  const [tab, setTab] = useState<SavedTab>("liked");
  const [lists, setLists] = useState<Record<PostKind, PostList>>({ liked: EMPTY_LIST, saved: EMPTY_LIST });
  const [tried, setTried] = useState<Tried | null>(null);
  const wearing = useRef(false);
  const shown = useRef(lists);
  shown.current = lists;
  /** 칸마다 받은 쪽 수. 게시물을 보고 돌아올 때 그만큼 다시 받아 보던 자리를 지킨다 */
  const pages = useRef<Record<PostKind, number>>({ liked: 1, saved: 1 });

  const reread = useCallback(async (kind: PostKind): Promise<boolean> => {
    // 보던 목록이 있으면 다시 받는 동안에도, 받지 못해도 그대로 둔다.
    const keep = (list: PostList) => list.status === "ready";
    setLists((current) =>
      keep(current[kind]) ? current : { ...current, [kind]: { ...current[kind], status: "loading" } },
    );
    const wanted = pages.current[kind];
    const page = await rereadPages((cursor) => loadMarkedPosts(kind, cursor), wanted);
    // 다시 받는 사이 아래로 내려 다음 쪽이 붙었다. 늘어난 길이로 다시 받는다.
    if (page && pages.current[kind] !== wanted) return reread(kind);
    setLists((current) => {
      if (page) {
        const { posts, total, nextCursor } = page;
        return { ...current, [kind]: { status: "ready", posts, total, nextCursor, more: false, moreFailed: false } };
      }
      return keep(current[kind])
        ? current
        : { ...current, [kind]: { ...EMPTY_LIST, status: "failed" } };
    });
    return page !== null;
  }, []);
  const refreshControl = usePullRefresh(async () => tab === "tried" || (await reread(tab)));

  useShownEffect(
    useCallback(() => {
      let live = true;
      void reread("liked");
      void reread("saved");
      void Promise.all([loadTriedOutfits(), loadClosetImages("mine")]).then(([state, garments]) => {
        if (!live) return;
        setTried({
          twinKey: state.twinKey,
          recents: state.recents,
          catalog: new Map(buildCatalog(garments).map((item) => [item.key, item])),
        });
      });
      return () => {
        live = false;
      };
    }, [reread]),
  );

  const loadMore = (kind: PostKind) => {
    const list = lists[kind];
    if (list.status !== "ready" || list.more || !list.nextCursor) return;
    const cursor = list.nextCursor;
    setLists((current) => ({ ...current, [kind]: { ...current[kind], more: true, moreFailed: false } }));
    void loadMarkedPosts(kind, cursor).then((page) => {
      // 그사이 목록을 다시 읽었으면 붙이지 않는다.
      if (shown.current[kind].nextCursor !== cursor) return;
      if (page) pages.current[kind] += 1;
      setLists((current) => {
        const before = current[kind];
        if (!page) return { ...current, [kind]: { ...before, more: false, moreFailed: true } };
        const known = new Set(before.posts.map((post) => post.postId));
        return {
          ...current,
          [kind]: {
            ...before,
            posts: [...before.posts, ...page.posts.filter((post) => !known.has(post.postId))],
            nextCursor: page.nextCursor,
            more: false,
          },
        };
      });
    });
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace("/my"));
  const cell = (width - SPACE.gutter * 2 - GAP * (COLUMNS - 1)) / COLUMNS;

  const countOf = (kind: SavedTab): number | null => {
    if (kind === "tried") return tried ? tried.recents.length : null;
    const list = lists[kind];
    return list.status === "ready" ? list.total : null;
  };

  const wearTried = async (item: RecentOutfit) => {
    if (wearing.current) return;
    wearing.current = true;
    try {
      await rewearTriedOutfit(item.outfit, TRIED_REWORN);
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/fitting/coordi");
    } finally {
      wearing.current = false;
    }
  };

  const header = (
    <View style={[styles.header, { paddingTop: insets.top }]}>
      <View style={styles.headerRow}>
        <Pressable role="button" aria-label="뒤로" onPress={back} style={styles.iconButton}>
          <BackIcon color={COLOR.ink} />
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.title}>
          {SAVED_POSTS_TITLE}
        </Text>
      </View>
    </View>
  );

  if (feedOn !== true) {
    return (
      <View style={styles.screen}>
        {header}
        {feedOn === false ? (
          <View style={styles.center}>
            <Text style={styles.empty}>{SAVED_POSTS_CLOSED}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  const postGrid = (kind: PostKind) => {
    const list = lists[kind];
    if (list.status === "loading" && list.posts.length === 0) {
      return (
        <View style={styles.center}>
          <Spinner aria-label="목록을 불러오는 중" color={COLOR.ink} />
        </View>
      );
    }
    if (list.status === "failed") {
      return (
        <View style={styles.center}>
          <Text style={styles.empty}>{SAVED_LOAD_FAILED}</Text>
          <Pressable role="button" onPress={() => void reread(kind)} style={styles.reload}>
            <Text style={styles.reloadLabel}>{SAVED_RELOAD}</Text>
          </Pressable>
        </View>
      );
    }
    if (list.posts.length === 0) {
      return (
        <View style={styles.center}>
          <Text style={styles.empty}>{SAVED_EMPTY}</Text>
        </View>
      );
    }
    return (
      <FlatList
        key={kind}
        refreshControl={refreshControl}
        data={list.posts}
        keyExtractor={(post) => post.postId}
        numColumns={COLUMNS}
        role="list"
        aria-label={savedTabLabel(kind, null)}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.gridRow}
        onEndReached={() => {
          if (!list.moreFailed) loadMore(kind);
        }}
        onEndReachedThreshold={0.5}
        ListFooterComponent={
          list.moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={() => loadMore(kind)} /> : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            role="button"
            testID="saved-post-cell"
            aria-label={`${item.title} 게시물 보기`}
            onPress={() => router.push({ pathname: "/post/[postId]", params: { postId: item.postId } })}
            style={[styles.cell, { width: cell }]}
          >
            <ServerPhoto uri={item.imageUrl} resizeMode="cover" style={styles.fill} />
          </Pressable>
        )}
      />
    );
  };

  const triedGrid = () => {
    if (!tried) {
      return (
        <View style={styles.center}>
          <Spinner aria-label="목록을 불러오는 중" color={COLOR.ink} />
        </View>
      );
    }
    if (tried.recents.length === 0) {
      return (
        <View style={styles.center}>
          <Text style={styles.empty}>{TRIED_EMPTY}</Text>
        </View>
      );
    }
    const nameOf = (piece: OutfitPiece) => tried.catalog.get(refKey(piece.ref))?.shortName ?? "";
    return (
      <FlatList
        key="tried"
        data={tried.recents}
        keyExtractor={(item) => item.id}
        numColumns={COLUMNS}
        role="list"
        aria-label={savedTabLabel("tried", null)}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.gridRow}
        renderItem={({ item }) => {
          const title = outfitTitle(item.outfit, nameOf);
          return (
            <Pressable
              role="button"
              testID="tried-outfit-cell"
              aria-label={`${title} 코디 입히기`}
              onPress={() => void wearTried(item)}
              style={[styles.cell, { width: cell }]}
            >
              <RecentOutfitPicture twinKey={tried.twinKey} outfit={item.outfit} catalog={tried.catalog} />
              <Text style={styles.cellTitle} numberOfLines={1}>
                {title}
              </Text>
            </Pressable>
          );
        }}
      />
    );
  };

  return (
    <View style={styles.screen}>
      {header}
      <View role="tablist" aria-label="저장 칸" style={styles.tabs}>
        {SAVED_TABS.map((kind) => {
          const on = kind === tab;
          return (
            <Pressable
              key={kind}
              role="tab"
              aria-selected={on}
              onPress={() => setTab(kind)}
              style={[styles.tab, on && styles.tabOn]}
            >
              <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{savedTabLabel(kind, countOf(kind))}</Text>
            </Pressable>
          );
        })}
      </View>
      {tab === "tried" ? triedGrid() : postGrid(tab)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  header: { backgroundColor: COLOR.canvas },
  headerRow: { height: SIZE.header, flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.s4 },
  iconButton: { width: SIZE.hit, height: SIZE.hit, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 18, fontWeight: "700", color: COLOR.ink },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLOR.line, paddingHorizontal: 8 },
  tab: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: COLOR.ink },
  tabLabel: { fontSize: 15, fontWeight: "600", color: COLOR.sub },
  tabLabelOn: { color: COLOR.ink, fontWeight: "700" },
  grid: { paddingHorizontal: SPACE.gutter, paddingTop: 12, paddingBottom: SPACE.s32, gap: GAP },
  gridRow: { gap: GAP },
  cell: { aspectRatio: 3 / 4, borderRadius: 8, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
  cellTitle: { position: "absolute", left: 6, right: 6, bottom: 6, fontSize: 12, fontWeight: "700", color: COLOR.ink },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: SPACE.gutter },
  empty: { fontSize: 14, color: COLOR.muted, textAlign: "center" },
  reload: { height: 40, paddingHorizontal: 16, borderRadius: 10, justifyContent: "center", backgroundColor: COLOR.neutral },
  reloadLabel: { fontSize: 14, fontWeight: "600", color: COLOR.ink },
});
