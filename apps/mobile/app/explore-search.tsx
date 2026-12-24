import {
  EXPLORE_CLOSED,
  EXPLORE_QUERY_MAX,
  EXPLORE_SEARCH_PLACEHOLDER,
  firstResultTab,
  noSearchResultText,
  normalizeExploreQuery,
  RECENT_SEARCH_TITLE,
  searchResultTabs,
  SUGGEST_TAG,
  SUGGEST_USER,
  suggestTags,
  TRENDING_TAGS_TITLE,
  type SearchResultTab,
  EXPLORE_LOAD_FAILED,
  MORE_POSTS_FAILED,
} from "@nuno/feed";
import { FOLLOW_FAILED, isMatchedTag, toggleFollow } from "@nuno/social";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  EXPLORE_STYLE_TAGS,
  findPosts,
  findUsers,
  loadRecentSearches,
  loadTrendingTags,
  rereadPosts,
  saveRecentSearch,
  type UserFindRow as Row,
} from "../src/composition/explore";
import type { PostCard } from "../src/composition/feed";
import { setFollowing } from "../src/composition/social";
import { useAppToast } from "../src/ui/app-toast";
import { FeedCard } from "../src/ui/feed-card";
import { BackIcon, ClockIcon, SearchIcon } from "../src/ui/line-icon";
import { COLOR } from "../src/ui/theme";
import { LoadFailed, MoreLoadFailed } from "../src/ui/load-failed";
import { useFeedOn } from "../src/ui/use-feed-on";
import { UserFindRow } from "../src/ui/user-find-row";
import { Text } from "../src/ui/text";
import { TextInput } from "../src/ui/text-input";
import { useShownEffect } from "../src/ui/use-shown-effect";
import { KEYBOARD_SCROLL } from "../src/ui/keyboard-scroll";

const DEBOUNCE_MS = 300;
const SUGGEST_USERS = 3;
const SIDE = 16;
const GAP = 12;

interface Result {
  query: string;
  posts: PostCard[];
  postTotal: number;
  nextCursor: string | null;
  /** 받은 「코디」 쪽 수. 돌아와 다시 읽을 때 이만큼 받는다 */
  pages: number;
  /** 다음 쪽을 받지 못했다. 안내 줄이 떠 있는 동안 스크롤로는 다시 부르지 않는다 */
  moreFailed: boolean;
  /** 찾기를 받지 못했다 */
  failed: boolean;
  users: Row[];
  userTotal: number;
}

// 「탐색 검색」(2차 출시): 탐색 머리 검색창과 2차 출시 홈 머리글 검색창이 연다. 서버의 남의 게시물(코디)과 사용자를 찾는다.
// 1차 출시 「검색」(내 휴대폰의 코디와 옷)과 다른 화면이다. 입력 전에는 「최근 검색」 과 「요즘 많이 쓰는 태그」,
// 입력 중에는 유저와 태그 제안 줄, 찾은 뒤에는 「코디 N」, 「유저 N」 탭이다. 찾은 말은 이 휴대폰의 최근 검색에만 남는다.
export default function ExploreSearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const toast = useAppToast();
  const feedOn = useFeedOn();
  const [text, setText] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [trending, setTrending] = useState<string[]>([]);
  const [suggestUsers, setSuggestUsers] = useState<Row[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [tab, setTab] = useState<SearchResultTab>("posts");
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const ticket = useRef(0);
  const loadingMore = useRef(false);
  const shown = useRef<Result | null>(null);
  shown.current = result;

  const close = () => (router.canGoBack() ? router.back() : router.replace("/explore"));

  // 상세에서 숨기거나 차단하거나 신고하고 돌아오면 보던 결과도 다시 읽는다. 켜 둔 탭과 받은 쪽 수는 그대로 둔다.
  const reread = useCallback(async (now: Result) => {
    const mine = ++ticket.current;
    loadingMore.current = false;
    const [posts, users] = await Promise.all([rereadPosts({ query: now.query }, now.pages), findUsers({ query: now.query })]);
    if (mine !== ticket.current || !posts || !users) return;
    setResult({
      query: now.query,
      posts: posts.posts,
      postTotal: posts.total ?? 0,
      nextCursor: posts.nextCursor,
      pages: now.pages,
      moreFailed: false,
      failed: false,
      users: users.users,
      userTotal: users.total,
    });
  }, []);

  useShownEffect(
    useCallback(() => {
      void loadRecentSearches().then(setRecent, () => undefined);
      void loadTrendingTags().then(setTrending, () => undefined);
      if (shown.current) void reread(shown.current);
    }, [reread]),
  );

  const typing = text.trim().length > 0 && text !== result?.query;
  useEffect(() => {
    if (!typing || normalizeExploreQuery(text) === "") {
      setSuggestUsers([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void findUsers({ query: text }).then((rows) => {
        if (live) setSuggestUsers((rows?.users ?? []).slice(0, SUGGEST_USERS));
      });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, typing]);

  const run = async (raw: string) => {
    const query = raw.trim();
    if (normalizeExploreQuery(query) === "") return;
    Keyboard.dismiss();
    setText(query);
    const mine = ++ticket.current;
    loadingMore.current = false;
    void saveRecentSearch(query).then(setRecent, () => undefined);
    const [posts, users] = await Promise.all([findPosts({ query }), findUsers({ query })]);
    if (mine !== ticket.current) return;
    const next: Result = {
      query,
      posts: posts?.posts ?? [],
      postTotal: posts?.total ?? 0,
      nextCursor: posts?.nextCursor ?? null,
      pages: 1,
      moreFailed: false,
      failed: posts === null || users === null,
      users: users?.users ?? [],
      userTotal: users?.total ?? 0,
    };
    setResult(next);
    setTab(firstResultTab({ posts: next.postTotal, users: next.userTotal }));
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    if (contentOffset.y + layoutMeasurement.height < contentSize.height - 600) return;
    if (!result?.moreFailed) loadMore();
  };

  const loadMore = () => {
    if (!result?.nextCursor || loadingMore.current || tab !== "posts") return;
    loadingMore.current = true;
    const mine = ticket.current;
    void findPosts({ query: result.query, cursor: result.nextCursor }).then((page) => {
      if (mine !== ticket.current) return;
      loadingMore.current = false;
      setResult((now) =>
        now
          ? page
            ? {
                ...now,
                posts: [...now.posts, ...page.posts],
                nextCursor: page.nextCursor,
                pages: now.pages + 1,
                moreFailed: false,
              }
            : { ...now, moreFailed: true }
          : now,
      );
    });
  };

  const follow = async (row: Row) => {
    if (busy.has(row.userId) || !result) return;
    setBusy((now) => new Set(now).add(row.userId));
    const next = toggleFollow({ following: row.following, followerCount: row.followerCount });
    const patch = (state: { following: boolean; followerCount: number }) =>
      setResult((now) =>
        now
          ? { ...now, users: now.users.map((item) => (item.userId === row.userId ? { ...item, ...state } : item)) }
          : now,
      );
    patch(next);
    if (!(await setFollowing(row.userId, next.following))) {
      patch({ following: row.following, followerCount: row.followerCount });
      toast.show(FOLLOW_FAILED);
    }
    setBusy((now) => new Set([...now].filter((id) => id !== row.userId)));
  };

  const openPost = (postId: string) => router.push({ pathname: "/post/[postId]", params: { postId } });
  const openUser = (userId: string, isMe = false) =>
    isMe ? router.navigate("/my") : router.push({ pathname: "/user/[userId]", params: { userId } });

  if (feedOn !== true) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable role="button" aria-label="뒤로" onPress={close} style={styles.back}>
            <BackIcon color={COLOR.ink} />
          </Pressable>
        </View>
        {feedOn === false ? <Text style={styles.closed}>{EXPLORE_CLOSED}</Text> : null}
      </View>
    );
  }

  const tagSuggestions = typing ? suggestTags(text, [...EXPLORE_STYLE_TAGS, ...trending]) : [];
  const cardWidth = (width - SIDE * 2 - GAP) / 2;
  const counts = result ? { posts: result.postTotal, users: result.userTotal } : { posts: 0, users: 0 };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Text role="heading" aria-level={1} style={styles.hiddenHeading}>
        탐색 검색
      </Text>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" onPress={close} style={styles.back}>
          <BackIcon color={COLOR.ink} />
        </Pressable>
        <View style={styles.field}>
          <SearchIcon color={COLOR.sub} />
          <TextInput
            aria-label="검색어"
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => void run(text)}
            placeholder={EXPLORE_SEARCH_PLACEHOLDER}
            placeholderTextColor="#A8A59F"
            maxLength={EXPLORE_QUERY_MAX}
            returnKeyType="search"
            autoFocus
            style={styles.input}
          />
        </View>
        <Pressable role="button" onPress={() => void run(text)} style={styles.go}>
          <Text style={styles.goLabel}>검색</Text>
        </Pressable>
      </View>

      {typing ? (
        <ScrollView
          {...KEYBOARD_SCROLL}
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.body}
        >
          {suggestUsers.map((row) => (
            <Pressable
              key={row.userId}
              role="button"
              aria-label={`유저 ${row.name}`}
              onPress={() => openUser(row.userId)}
              style={styles.suggest}
            >
              <Text style={styles.suggestKind}>{SUGGEST_USER}</Text>
              <Text style={styles.suggestText} numberOfLines={1}>
                {row.name}
              </Text>
            </Pressable>
          ))}
          {tagSuggestions.map((tag) => (
            <Pressable
              key={tag}
              role="button"
              aria-label={`태그 #${tag}`}
              onPress={() => void run(tag)}
              style={styles.suggest}
            >
              <Text style={styles.suggestKind}>{SUGGEST_TAG}</Text>
              <Text style={styles.suggestText} numberOfLines={1}>
                #{tag}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : result?.failed ? (
        <LoadFailed message={EXPLORE_LOAD_FAILED} onRetry={() => void run(result.query)} />
      ) : result ? (
        <>
          <View role="tablist" aria-label="검색 결과" style={styles.tabs}>
            {searchResultTabs(counts).map(({ key, label }) => {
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
          <ScrollView
            {...KEYBOARD_SCROLL}
            onScroll={onScroll}
            scrollEventThrottle={100}
            contentContainerStyle={styles.body}
          >
            {counts.posts + counts.users === 0 ? (
              <Text style={styles.none}>{noSearchResultText(result.query)}</Text>
            ) : tab === "posts" ? (
              <View style={styles.cards}>
                {result.posts.map((post) => (
                  <FeedCard
                    key={post.postId}
                    post={post}
                    width={cardWidth}
                    aspectRatio={4 / 5}
                    titleFirst
                    onOpen={() => openPost(post.postId)}
                    onAuthor={() => openUser(post.author.userId, post.author.isMe)}
                  />
                ))}
                {result.moreFailed ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={loadMore} /> : null}
              </View>
            ) : (
              result.users.map((row) => (
                <UserFindRow
                  key={row.userId}
                  row={row}
                  similar={false}
                  matched={(tag) => isMatchedTag(tag, { chip: null, query: result.query, similarTo: [] })}
                  busy={busy.has(row.userId)}
                  onOpen={() => openUser(row.userId)}
                  onPost={openPost}
                  onFollow={() => void follow(row)}
                />
              ))
            )}
          </ScrollView>
        </>
      ) : (
        <ScrollView
          {...KEYBOARD_SCROLL}
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.body}
        >
          {recent.length > 0 ? (
            <View style={styles.section}>
              <Text role="heading" aria-level={2} style={styles.sectionTitle}>
                {RECENT_SEARCH_TITLE}
              </Text>
              {recent.map((word) => (
                <Pressable
                  key={word}
                  role="button"
                  aria-label={`최근 검색 ${word}`}
                  onPress={() => void run(word)}
                  style={styles.recent}
                >
                  <ClockIcon color={COLOR.sub} />
                  <Text style={styles.recentText} numberOfLines={1}>
                    {word}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {trending.length > 0 ? (
            <View style={styles.section}>
              <Text role="heading" aria-level={2} style={styles.sectionTitle}>
                {TRENDING_TAGS_TITLE}
              </Text>
              <View style={styles.chips}>
                {trending.map((tag) => (
                  <Pressable key={tag} role="button" onPress={() => void run(tag)} style={styles.chip}>
                    <Text style={styles.chipLabel}>{tag}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  closed: { marginTop: 48, textAlign: "center", fontSize: 15, color: COLOR.sub },
  header: { flexDirection: "row", alignItems: "center", gap: 4, height: 52, paddingLeft: 4, paddingRight: 12 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  field: {
    flex: 1,
    minWidth: 0,
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLOR.neutral,
  },
  input: { flex: 1, minWidth: 0, height: 40, fontSize: 15, color: COLOR.ink },
  go: { height: 44, paddingLeft: 10, paddingRight: 4, justifyContent: "center" },
  goLabel: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  body: { paddingBottom: 40 },
  section: { paddingHorizontal: 16, paddingTop: 16 },
  sectionTitle: { fontSize: 14, fontWeight: "700", color: COLOR.ink, marginBottom: 6 },
  recent: { flexDirection: "row", alignItems: "center", gap: 10, height: 44 },
  recentText: { flex: 1, fontSize: 15, color: COLOR.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  chip: { height: 34, paddingHorizontal: 12, borderRadius: 10, justifyContent: "center", backgroundColor: COLOR.neutral },
  chipLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
  suggest: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.line,
  },
  suggestKind: { width: 32, fontSize: 12, color: COLOR.muted },
  suggestText: { flex: 1, fontSize: 15, color: COLOR.ink },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLOR.line, paddingHorizontal: 4 },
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
  tabLabel: { fontSize: 14, fontWeight: "600", color: COLOR.sub },
  tabLabelOn: { fontWeight: "700", color: COLOR.ink },
  none: { marginTop: 24, marginHorizontal: 16, fontSize: 14, lineHeight: 21, color: COLOR.ink },
  cards: { flexDirection: "row", flexWrap: "wrap", gap: GAP, rowGap: 16, paddingHorizontal: SIDE, paddingTop: 16 },
});
