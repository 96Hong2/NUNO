import { MY_POSTS_CLOSED, MY_POSTS_LABEL, USER_POSTS_EMPTY } from "@nuno/feed";
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadMyPosts } from "../src/composition/feed";
import { BackIcon } from "../src/ui/line-icon";
import { gridStyles, PostPageGrid } from "../src/ui/post-page-grid";
import { Text } from "../src/ui/text";
import { COLOR, SIZE, SPACE } from "../src/ui/theme";
import { useFeedOn } from "../src/ui/use-feed-on";
import { usePostPages } from "../src/ui/use-post-pages";
import { usePullRefresh } from "../src/ui/use-pull-refresh";
import { useShownEffect } from "../src/ui/use-shown-effect";

async function readMine(cursor: string | null) {
  const page = await loadMyPosts(cursor);
  return page && { posts: page.posts, total: page.count, nextCursor: page.nextCursor };
}

// 「내 게시물」(마이의 같은 이름 줄에서 연다, 2차 출시). 내가 올린 게시물을 최근 순 사진 3열로 보인다.
// 「나만 보기」 로 올린 것도 있다. 화면에 돌아올 때마다 다시 읽어, 상세에서 삭제한 게시물이 빠진다.
export default function MyPostsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const feedOn = useFeedOn();
  const { list, reread, loadMore } = usePostPages(readMine);
  const refreshControl = usePullRefresh(reread);
  useShownEffect(useCallback(() => void reread(), [reread]));

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <Pressable
            role="button"
            aria-label="뒤로"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/my"))}
            style={styles.iconButton}
          >
            <BackIcon color={COLOR.ink} />
          </Pressable>
          <Text role="heading" aria-level={1} style={styles.title}>
            {MY_POSTS_LABEL}
          </Text>
        </View>
      </View>
      {feedOn === false ? (
        <View style={gridStyles.center}>
          <Text style={gridStyles.empty}>{MY_POSTS_CLOSED}</Text>
        </View>
      ) : null}
      {feedOn ? (
        <PostPageGrid
          list={list}
          label={MY_POSTS_LABEL}
          emptyText={USER_POSTS_EMPTY}
          onReload={() => void reread()}
          onMore={loadMore}
          refreshControl={refreshControl}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  header: { backgroundColor: COLOR.canvas },
  headerRow: { height: SIZE.header, flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.s4 },
  iconButton: { width: SIZE.hit, height: SIZE.hit, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 18, fontWeight: "700", color: COLOR.ink },
});
