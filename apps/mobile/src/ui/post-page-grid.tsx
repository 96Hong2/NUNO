import { MORE_POSTS_FAILED, SAVED_LOAD_FAILED, SAVED_RELOAD } from "@nuno/feed";
import { useRouter } from "expo-router";
import type { ReactElement } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type RefreshControlProps,
} from "react-native";
import { MoreLoadFailed } from "./load-failed";
import { ServerPhoto } from "./server-photo";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { COLOR, SPACE } from "./theme";
import type { PostPages } from "./use-post-pages";

export const GRID_COLUMNS = 3;
const GAP = 4;

/** 사진 3열 격자의 칸 폭 */
export function useGridCellWidth(): number {
  return (useWindowDimensions().width - SPACE.gutter * 2 - GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
}

// 게시물 사진 3열 격자. 「저장」 화면의 「좋아요」, 「저장」 탭과 「내 게시물」 화면이 함께 쓴다.
// 읽는 중, 읽지 못함, 없음도 여기서 그린다. 칸을 누르면 게시물 상세다.
export function PostPageGrid({
  list,
  label,
  emptyText,
  onReload,
  onMore,
  refreshControl,
}: {
  list: PostPages;
  label: string;
  emptyText: string;
  onReload: () => void;
  onMore: () => void;
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const router = useRouter();
  const cell = useGridCellWidth();
  if (list.status === "loading" && list.posts.length === 0) {
    return (
      <View style={gridStyles.center}>
        <Spinner aria-label="목록을 불러오는 중" color={COLOR.ink} />
      </View>
    );
  }
  if (list.status === "failed") {
    return (
      <View style={gridStyles.center}>
        <Text style={gridStyles.empty}>{SAVED_LOAD_FAILED}</Text>
        <Pressable role="button" onPress={onReload} style={styles.reload}>
          <Text style={styles.reloadLabel}>{SAVED_RELOAD}</Text>
        </Pressable>
      </View>
    );
  }
  if (list.posts.length === 0) {
    return (
      <View style={gridStyles.center}>
        <Text style={gridStyles.empty}>{emptyText}</Text>
      </View>
    );
  }
  return (
    <FlatList
      refreshControl={refreshControl}
      data={list.posts}
      keyExtractor={(post) => post.postId}
      numColumns={GRID_COLUMNS}
      role="list"
      aria-label={label}
      contentContainerStyle={gridStyles.grid}
      columnWrapperStyle={gridStyles.gridRow}
      onEndReached={() => {
        if (!list.moreFailed) onMore();
      }}
      onEndReachedThreshold={0.5}
      ListFooterComponent={
        list.moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={onMore} /> : undefined
      }
      renderItem={({ item }) => (
        <Pressable
          role="button"
          testID="post-cell"
          aria-label={`${item.title} 게시물 보기`}
          onPress={() => router.push({ pathname: "/post/[postId]", params: { postId: item.postId } })}
          style={[gridStyles.cell, { width: cell }]}
        >
          <ServerPhoto uri={item.imageUrl} resizeMode="cover" style={styles.fill} />
        </Pressable>
      )}
    />
  );
}

export const gridStyles = StyleSheet.create({
  grid: { paddingHorizontal: SPACE.gutter, paddingTop: 12, paddingBottom: SPACE.s32, gap: GAP },
  gridRow: { gap: GAP },
  cell: { aspectRatio: 3 / 4, borderRadius: 8, overflow: "hidden", backgroundColor: COLOR.stage },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: SPACE.gutter },
  empty: { fontSize: 14, color: COLOR.muted, textAlign: "center" },
});

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  reload: { height: 40, paddingHorizontal: 16, borderRadius: 10, justifyContent: "center", backgroundColor: COLOR.neutral },
  reloadLabel: { fontSize: 14, fontWeight: "600", color: COLOR.ink },
});
