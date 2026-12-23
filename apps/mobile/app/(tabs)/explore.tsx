import { EXPLORE_CLOSED, EXPLORE_HEAD_PLACEHOLDER, EXPLORE_TABS, readExploreTab, type ExploreTab } from "@nuno/feed";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EXPLORE_STYLE_TAGS, loadCreators, type ExploreCreator } from "../../src/composition/explore";
import { ExploreCoordi } from "../../src/ui/explore-coordi";
import { ExploreCreatorsRow } from "../../src/ui/explore-creators-row";
import { ExploreRecommended } from "../../src/ui/explore-recommended";
import { ExploreUsers, type UserChip } from "../../src/ui/explore-users";
import { SearchIcon } from "../../src/ui/line-icon";
import { useProfile } from "../../src/ui/profile-gate";
import { COLOR } from "../../src/ui/theme";
import { useFeedOn } from "../../src/ui/use-feed-on";
import { useProfileEditor } from "../../src/ui/use-profile-editor";
import { Text } from "../../src/ui/text";
import { useShownEffect } from "../../src/ui/use-shown-effect";
import { KEYBOARD_SCROLL } from "../../src/ui/keyboard-scroll";
import { usePullRefresh } from "../../src/ui/use-pull-refresh";

/** 바닥에서 이만큼 남으면 다음 쪽을 부른다 */
const END_THRESHOLD = 600;

// 하단 탭 「탐색」(2차 출시). 머리 검색창, 「이번 주 주목받는 유저」, 탭 줄 「추천」「코디」「유저」, 칸 내용 순이다.
// 탭 줄은 내리면 검색창 아래에 붙는다. 하단 「탐색」 을 누르면 늘 「추천」 칸이고(탭 레이아웃이 새 n 값을 준다),
// 다른 화면이 tab=users&tag=<태그> 로 열면 그 칸과 칩이다. 화면이 다시 보이면 지금 칸을 다시 읽는다
// (상세에서 신고, 숨김, 차단하고 돌아온 경우).
export default function ExploreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const params = useLocalSearchParams<{
    n?: string;
    reset?: string;
    top?: string;
    tab?: string;
    tag?: string;
  }>();
  const feedOn = useFeedOn();
  const { profile } = useProfile();
  const editor = useProfileEditor();
  const [tab, setTab] = useState<ExploreTab>(() => readExploreTab(params.tab));
  const [chip, setChip] = useState<UserChip>(() => chipFrom(params.tag));
  const [creators, setCreators] = useState<ExploreCreator[] | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [more, setMore] = useState(0);
  const [usersKey, setUsersKey] = useState(0);

  // 하단 탭(reset)과 다른 화면(n)의 여는 신호. 처음 칸과 칩을 그 값으로 맞추고 유저 칸 검색 칸을 비운다.
  const signal = params.reset ?? params.n;
  useEffect(() => {
    if (signal === undefined) return;
    setTab(params.reset !== undefined ? "recommended" : readExploreTab(params.tab));
    setChip(params.reset !== undefined ? null : chipFrom(params.tag));
    setUsersKey((key) => key + 1);
    // 신호가 바뀔 때만 맞춘다.
  }, [signal]);

  // 탐색을 보는 중에 하단 「탐색」 을 다시 누르면(top) 맨 위로 간다. 다른 탭에서 돌아올 때는 보던 자리 그대로다.
  const scroll = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    if (params.top !== undefined) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [params.top]);

  // 다른 화면에서 돌아오면 다시 읽는다. 처음 보일 때는 아래 줄과 칸이 스스로 읽으므로 더 부르지 않는다.
  const shownBefore = useRef(false);
  useShownEffect(
    useCallback(() => {
      if (shownBefore.current) setRefresh((value) => value + 1);
      shownBefore.current = true;
    }, []),
  );

  // 당겨서 새로 읽기. 지금 칸이 다시 읽고 onRead 로 알리면 끝난다.
  const pulled = useRef<((done: boolean) => void) | null>(null);
  const refreshControl = usePullRefresh(
    () =>
      new Promise((resolve) => {
        pulled.current = resolve;
        setRefresh((value) => value + 1);
      }),
  );
  const onRead = (done: boolean) => {
    pulled.current?.(done);
    pulled.current = null;
  };

  useEffect(() => {
    if (feedOn !== true) return;
    let live = true;
    void loadCreators().then((rows) => {
      // 읽지 못했으면 보던 줄을 두고, 아직 없었으면 빈 자리를 치운다.
      if (live) setCreators((now) => rows ?? now ?? []);
    });
    return () => {
      live = false;
    };
  }, [feedOn, refresh]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - END_THRESHOLD) {
      setMore((value) => value + 1);
    }
  };

  const openPost = (postId: string) => router.push({ pathname: "/post/[postId]", params: { postId } });
  const openUser = (userId: string, isMe = false) =>
    isMe ? router.navigate("/my") : router.push({ pathname: "/user/[userId]", params: { userId } });

  if (feedOn !== true) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {feedOn === false ? <Text style={styles.closed}>{EXPLORE_CLOSED}</Text> : null}
      </View>
    );
  }

  return (
    <View testID="explore-screen" style={[styles.screen, { paddingTop: insets.top }]}>
      <Text role="heading" aria-level={1} style={styles.hiddenHeading}>
        탐색
      </Text>
      <View style={styles.head}>
        <Pressable
          role="button"
          aria-label="탐색 검색 열기"
          onPress={() => router.push("/explore-search")}
          style={styles.searchBar}
        >
          <SearchIcon color={COLOR.sub} />
          <Text style={styles.searchPlaceholder}>{EXPLORE_HEAD_PLACEHOLDER}</Text>
        </Pressable>
      </View>
      <ScrollView
        ref={scroll}
        refreshControl={refreshControl}
        stickyHeaderIndices={[1]}
        onScroll={onScroll}
        scrollEventThrottle={100}
        {...KEYBOARD_SCROLL}
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.body}
      >
        <ExploreCreatorsRow creators={creators} onOpen={(userId) => openUser(userId)} />
        {/* 위에 붙는 줄은 아이폰에서 스타일이 바깥 상자로 옮겨진다. 한 겹 감싸야 칸이 가로로 놓인다. */}
        <View>
          <View role="tablist" aria-label="탐색 칸" style={styles.tabs}>
            {EXPLORE_TABS.map(({ key, label }) => {
              const on = key === tab;
              return (
                <Pressable
                  key={key}
                  role="tab"
                  aria-selected={on}
                  onPress={() => setTab(key)}
                  style={[styles.tab, on && styles.tabOn]}
                >
                  <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View>
          {tab === "recommended" ? (
            <ExploreRecommended
              width={width}
              refresh={refresh}
              onRead={onRead}
              more={more}
              onPost={(post) => openPost(post.postId)}
              onLook={(look) =>
                router.push({
                  pathname: "/user/[userId]/featured",
                  params: { userId: look.ownerId, result: look.resultId },
                })
              }
              onAuthor={openUser}
            />
          ) : tab === "coordi" ? (
            <ExploreCoordi
              width={width}
              refresh={refresh}
              onRead={onRead}
              more={more}
              onPost={(post) => openPost(post.postId)}
              onAuthor={openUser}
            />
          ) : (
            <ExploreUsers
              key={usersKey}
              refresh={refresh}
              onRead={onRead}
              chip={chip}
              onChip={setChip}
              myTags={profile.styleTags}
              onPickTags={editor.openTags}
              onOpen={(userId) => openUser(userId)}
              onPost={openPost}
            />
          )}
        </View>
      </ScrollView>
      {editor.sheets}
    </View>
  );
}

function chipFrom(tag: string | undefined): UserChip {
  return tag && EXPLORE_STYLE_TAGS.includes(tag) ? { kind: "tag", tag } : null;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  closed: { marginTop: 48, textAlign: "center", fontSize: 15, color: COLOR.sub },
  head: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4, backgroundColor: COLOR.canvas },
  searchBar: {
    height: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: COLOR.neutral,
  },
  searchPlaceholder: { fontSize: 15, color: "#8A8682" },
  body: { paddingBottom: 32 },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: COLOR.line,
    backgroundColor: COLOR.canvas,
  },
  tab: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: -1,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: COLOR.ink },
  tabLabel: { fontSize: 15, fontWeight: "600", color: COLOR.sub },
  tabLabelOn: { fontWeight: "700", color: COLOR.ink },
});
