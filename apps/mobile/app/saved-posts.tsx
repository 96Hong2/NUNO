import {
  SAVED_EMPTY,
  SAVED_POSTS_CLOSED,
  SAVED_POSTS_TITLE,
  SAVED_TABS,
  savedTabLabel,
  TRIED_EMPTY,
  TRIED_REWORN,
  type SavedTab,
} from "@nuno/feed";
import { outfitTitle, refKey, type OutfitPiece, type RecentOutfit } from "@nuno/outfit";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadMarkedPosts } from "../src/composition/feed";
import { loadTriedOutfits, rewearTriedOutfit } from "../src/composition/outfit";
import { loadClosetImages } from "../src/composition/wardrobe";
import { buildCatalog, type CatalogItem } from "../src/ui/coordi-catalog";
import { BackIcon } from "../src/ui/line-icon";
import { RecentOutfitPicture } from "../src/ui/recent-outfit-picture";
import { Spinner } from "../src/ui/spinner";
import { COLOR, SIZE, SPACE } from "../src/ui/theme";
import { useFeedOn } from "../src/ui/use-feed-on";
import { GRID_COLUMNS, gridStyles, PostPageGrid, useGridCellWidth } from "../src/ui/post-page-grid";
import { Text } from "../src/ui/text";
import { usePostPages } from "../src/ui/use-post-pages";
import { usePullRefresh } from "../src/ui/use-pull-refresh";
import { useShownEffect } from "../src/ui/use-shown-effect";

const readLiked = (cursor: string | null) => loadMarkedPosts("liked", cursor);
const readSaved = (cursor: string | null) => loadMarkedPosts("saved", cursor);

interface Tried {
  twinKey: string;
  recents: RecentOutfit[];
  catalog: ReadonlyMap<string, CatalogItem>;
}

// 「저장」(마이 「게시물 저장」 에서 연다, 2차 출시). 머리 줄 ‹ 와 왼쪽 제목 「저장」, 탭 「좋아요 N」, 「저장 N」, 「입혀 본 코디 N」.
// 「좋아요」, 「저장」 은 내가 좋아요하거나 저장한 게시물 사진 3열 격자이고 누르면 게시물 상세다.
// 「입혀 본 코디」 는 대표 트윈의 최근 코디이고 누르면 그 코디를 다시 입혀 「코디」 무대로 간다.
// 화면에 돌아올 때마다 다시 읽는다. 피드가 닫혔으면(1차 출시 범위, 로그인 전, 스위치 꺼짐) 닫힘 글만 보인다.
export default function SavedPostsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const cell = useGridCellWidth();
  const feedOn = useFeedOn();
  const [tab, setTab] = useState<SavedTab>("liked");
  const liked = usePostPages(readLiked);
  const saved = usePostPages(readSaved);
  const [tried, setTried] = useState<Tried | null>(null);
  const wearing = useRef(false);
  const rereadLiked = liked.reread;
  const rereadSaved = saved.reread;
  const refreshControl = usePullRefresh(async () => tab === "tried" || (await (tab === "liked" ? rereadLiked : rereadSaved)()));

  useShownEffect(
    useCallback(() => {
      let live = true;
      void rereadLiked();
      void rereadSaved();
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
    }, [rereadLiked, rereadSaved]),
  );

  const back = () => (router.canGoBack() ? router.back() : router.replace("/my"));

  const countOf = (kind: SavedTab): number | null => {
    if (kind === "tried") return tried ? tried.recents.length : null;
    const { list } = kind === "liked" ? liked : saved;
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
          <View style={gridStyles.center}>
            <Text style={gridStyles.empty}>{SAVED_POSTS_CLOSED}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  const postGrid = (kind: "liked" | "saved") => {
    const { list, reread, loadMore } = kind === "liked" ? liked : saved;
    return (
      <PostPageGrid
        key={kind}
        list={list}
        label={savedTabLabel(kind, null)}
        emptyText={SAVED_EMPTY}
        onReload={() => void reread()}
        onMore={loadMore}
        refreshControl={refreshControl}
      />
    );
  };

  const triedGrid = () => {
    if (!tried) {
      return (
        <View style={gridStyles.center}>
          <Spinner aria-label="목록을 불러오는 중" color={COLOR.ink} />
        </View>
      );
    }
    if (tried.recents.length === 0) {
      return (
        <View style={gridStyles.center}>
          <Text style={gridStyles.empty}>{TRIED_EMPTY}</Text>
        </View>
      );
    }
    const nameOf = (piece: OutfitPiece) => tried.catalog.get(refKey(piece.ref))?.shortName ?? "";
    return (
      <FlatList
        key="tried"
        data={tried.recents}
        keyExtractor={(item) => item.id}
        numColumns={GRID_COLUMNS}
        role="list"
        aria-label={savedTabLabel("tried", null)}
        contentContainerStyle={gridStyles.grid}
        columnWrapperStyle={gridStyles.gridRow}
        renderItem={({ item }) => {
          const title = outfitTitle(item.outfit, nameOf);
          return (
            <Pressable
              role="button"
              testID="tried-outfit-cell"
              aria-label={`${title} 코디 입히기`}
              onPress={() => void wearTried(item)}
              style={[gridStyles.cell, { width: cell }]}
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
  cellTitle: { position: "absolute", left: 6, right: 6, bottom: 6, fontSize: 12, fontWeight: "700", color: COLOR.ink },
});
