import {
  FOLLOW_FAILED,
  formatFollowCount,
  toggleFollow,
  UNVIEWABLE_PROFILE,
  type FollowState,
} from "@nuno/social";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { MORE_POSTS_FAILED, USER_POSTS_EMPTY, USER_POSTS_LOAD_FAILED } from "@nuno/feed";
import { loadUserPosts, rereadPages, type UserPostsPage } from "../../../src/composition/feed";
import { blockUser } from "../../../src/composition/safety";
import { loadUserProfile, setFollowing, type UserProfileLoad } from "../../../src/composition/social";
import { useAppToast } from "../../../src/ui/app-toast";
import { FollowButton } from "../../../src/ui/follow-button";
import { ConfirmSheet } from "../../../src/ui/generate-sheets";
import { InitialAvatar } from "../../../src/ui/initial-avatar";
import { LinkIcon } from "../../../src/ui/line-icon";
import { LIST_LOADING, LoadFailed, LoadingMark, MoreLoadFailed } from "../../../src/ui/load-failed";
import { OverlayHeader } from "../../../src/ui/overlay-screen";
import { OverlaySheet } from "../../../src/ui/overlay-sheet";
import { ProfileLookbooks } from "../../../src/ui/profile-lookbooks";
import { usePublicWornSheet } from "../../../src/ui/public-worn-sheet";
import { Spinner } from "../../../src/ui/spinner";
import { COLOR, SPACE } from "../../../src/ui/theme";
import { useFeedOn } from "../../../src/ui/use-feed-on";
import { ServerPhoto } from "../../../src/ui/server-photo";
import { Text } from "../../../src/ui/text";
import { useShownEffect } from "../../../src/ui/use-shown-effect";

/** 목록 끝에서 이만큼 남았을 때 다음 쪽을 받는다 */
const END_THRESHOLD = 600;

type Load = { kind: "loading" } | UserProfileLoad;

// 남의 프로필(2차 출시). 머리 줄 이름과 「더 보기」, 이름 첫 글자 원, 「팔로워」 와 「팔로잉」 수, 소개, 해시태그,
// 링크 줄, 「팔로우」, 「대표 룩」 줄, 「전체」(게시물)와 「룩북」 탭 차례다. 피드가 닫혔으면 「게시물」 수와 「전체」 탭이 없다.
// 화면에 들어올 때마다 서버에서 다시 읽는다(그림 주소 기한).
// 닫힌 프로필, 없는 사용자, 1차 출시 범위, 스위치 꺼짐은 모두 「볼 수 없는 프로필이에요」 다.
export default function UserProfileScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const router = useRouter();
  // 탐색이 열렸으면 해시태그 칩을 눌러 「탐색」 의 「유저」 칸을 그 칩을 켠 채 연다. 닫혔으면 누르지 않는 칩이다.
  const exploreOn = useFeedOn() === true;
  const toast = useAppToast();
  const worn = usePublicWornSheet();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [follow, setFollow] = useState<FollowState | null>(null);
  const [following, setFollowingBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blocking, setBlocking] = useState(false);
  // 피드가 열렸으면 「게시물」 수와 「전체」 탭을 더한다. 닫혔으면 null 이고 「룩북」 탭만이다.
  const [posts, setPosts] = useState<UserPostsPage | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const loadingMore = useRef(false);
  const shownPosts = useRef(posts);
  shownPosts.current = posts;
  /** 받은 쪽 수. 게시물을 보고 돌아올 때 그만큼 다시 받아 보던 자리를 지킨다 */
  const pages = useRef(1);
  const [tab, setTab] = useState<"all" | "lookbook">("all");

  const rereadPosts = useCallback(async (): Promise<void> => {
    const wanted = pages.current;
    const loaded = await rereadPages((cursor) => loadUserPosts(userId, cursor), wanted);
    // 다시 받는 사이 다음 쪽이 붙었다. 늘어난 길이로 다시 받는다.
    if (loaded && pages.current !== wanted) return rereadPosts();
    setPostsFailed(loaded === null);
    // 받지 못했으면 보던 목록을 그대로 둔다.
    if (!loaded) return;
    setPosts(loaded);
    setMoreFailed(false);
  }, [userId]);

  const [attempt, setAttempt] = useState(0);
  useShownEffect(
    useCallback(() => {
      let live = true;
      // 게시물은 프로필을 기다리지 않고 함께 읽는다. 프로필이 닫혀 있으면 그리지 않는다.
      void rereadPosts();
      void loadUserProfile(userId).then((next) => {
        if (!live) return;
        if (next.kind === "me") {
          router.replace("/my");
          return;
        }
        // 돌아올 때의 다시 읽기가 실패하면 보던 프로필을 그대로 둔다.
        setLoad((now) => (next.kind === "failed" && now.kind === "ready" ? now : next));
        if (next.kind === "ready") {
          setFollow({ following: next.profile.following, followerCount: next.profile.followerCount });
        }
      });
      return () => {
        live = false;
      };
    }, [userId, router, attempt, rereadPosts]),
  );
  const retry = () => {
    setLoad({ kind: "loading" });
    setAttempt((now) => now + 1);
  };

  const loadMore = () => {
    const cursor = posts?.nextCursor;
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    void loadUserPosts(userId, cursor).then((page) => {
      loadingMore.current = false;
      // 그사이 목록을 다시 읽었으면 붙이지 않는다.
      if (shownPosts.current?.nextCursor !== cursor) return;
      setMoreFailed(page === null);
      if (!page) return;
      pages.current += 1;
      setPosts((now) => {
        if (!now) return now;
        const known = new Set(now.posts.map((post) => post.postId));
        return {
          ...now,
          posts: [...now.posts, ...page.posts.filter((post) => !known.has(post.postId))],
          nextCursor: page.nextCursor,
        };
      });
    });
  };
  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    if (contentOffset.y + layoutMeasurement.height < contentSize.height - END_THRESHOLD) return;
    if (tab === "all" && !moreFailed) loadMore();
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));
  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/home");
  };

  const pressFollow = async () => {
    if (!follow || following) return;
    const before = follow;
    const next = toggleFollow(before);
    setFollow(next);
    setFollowingBusy(true);
    const ok = await setFollowing(userId, next.following);
    setFollowingBusy(false);
    if (!ok) {
      setFollow(before);
      toast.show(FOLLOW_FAILED);
    }
  };

  const block = async () => {
    if (blocking) return;
    setBlocking(true);
    const outcome = await blockUser(userId);
    setBlocking(false);
    if (outcome === "failed") {
      toast.show("차단하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setBlockOpen(false);
    if (outcome === "self") return;
    setLoad({ kind: "closed" });
    toast.show("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");
  };

  const profile = load.kind === "ready" ? load.profile : null;
  // 피드가 열렸으면 게시물이 늦게 와도 「전체」 탭 자리를 먼저 둔다. 「룩북」 을 보이다가 바뀌지 않게 한다.
  const showAll = posts !== null || exploreOn;
  const openList = (kind: "followers" | "following") =>
    router.push({
      pathname: "/user/[userId]/follows",
      params: { userId, kind, name: profile?.name ?? "" },
    });

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title={profile?.name}
        onBack={close}
        titleInset={56}
        right={
          profile ? (
            <Pressable
              role="button"
              aria-label="더 보기"
              onPress={() => setMenuOpen(true)}
              style={styles.more}
            >
              <Text style={styles.moreGlyph}>⋯</Text>
            </Pressable>
          ) : null
        }
      />
      {load.kind === "loading" ? (
        <View style={styles.center}>
          <Spinner aria-label="프로필을 불러오는 중" color={COLOR.ink} />
        </View>
      ) : null}
      {load.kind === "failed" ? (
        <View style={styles.center}>
          <LoadFailed message="프로필을 불러오지 못했어요" onRetry={retry} />
        </View>
      ) : null}
      {load.kind === "closed" || load.kind === "signed_out" ? (
        <View style={styles.center}>
          <Text role="heading" aria-level={2} style={styles.deadTitle}>
            {UNVIEWABLE_PROFILE}
          </Text>
          <Pressable role="button" onPress={goHome} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>NUNO 둘러보기</Text>
          </Pressable>
        </View>
      ) : null}
      {profile && follow ? (
        <ScrollView
          testID="user-profile"
          onScroll={onScroll}
          scrollEventThrottle={100}
          contentContainerStyle={styles.body}
        >
          <View style={styles.top}>
            <InitialAvatar name={profile.name} size={84} />
            <View style={styles.counts}>
              {posts ? (
                <View aria-label={`게시물 ${formatFollowCount(posts.count)}`} style={styles.count}>
                  <Text style={styles.countValue}>{formatFollowCount(posts.count)}</Text>
                  <Text style={styles.countLabel}>게시물</Text>
                </View>
              ) : null}
              <Pressable
                role="button"
                aria-label={`팔로워 ${formatFollowCount(follow.followerCount)}`}
                onPress={() => openList("followers")}
                style={styles.count}
              >
                <Text style={styles.countValue}>{formatFollowCount(follow.followerCount)}</Text>
                <Text style={styles.countLabel}>팔로워</Text>
              </Pressable>
              <Pressable
                role="button"
                aria-label={`팔로잉 ${formatFollowCount(profile.followingCount)}`}
                onPress={() => openList("following")}
                style={styles.count}
              >
                <Text style={styles.countValue}>{formatFollowCount(profile.followingCount)}</Text>
                <Text style={styles.countLabel}>팔로잉</Text>
              </Pressable>
            </View>
          </View>
          <Text style={styles.name}>{profile.name}</Text>
          {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
          {profile.styleTags.length > 0 ? (
            <View role="list" aria-label="해시태그" style={styles.tags}>
              {profile.styleTags.map((tag) => (
                <View key={tag} role="listitem">
                  {exploreOn ? (
                    <Pressable
                      role="link"
                      aria-label={`#${tag} 유저 찾기`}
                      onPress={() =>
                        router.navigate({
                          pathname: "/explore",
                          params: { tab: "users", tag, n: String(Date.now()) },
                        })
                      }
                      style={styles.tag}
                    >
                      <Text style={styles.tagLabel}>#{tag}</Text>
                    </Pressable>
                  ) : (
                    <View style={styles.tag}>
                      <Text style={styles.tagLabel}>#{tag}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          ) : null}
          {profile.links.length > 0 ? (
            <View style={styles.links}>
              {profile.links.map((link) => (
                <Pressable
                  key={link}
                  role="link"
                  aria-label={link}
                  onPress={() => void Linking.openURL(`https://${link}`).catch(() => undefined)}
                  style={styles.link}
                >
                  <LinkIcon color={COLOR.sub} />
                  <Text style={styles.linkLabel} numberOfLines={1}>
                    {link}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <FollowButton
            following={follow.following}
            variant="solid"
            busy={following}
            onPress={() => void pressFollow()}
            style={styles.follow}
          />
          {profile.featured.length > 0 ? (
            <View style={styles.featured}>
              <Text style={styles.featuredLabel}>대표 룩</Text>
              <View style={styles.featuredRow}>
                {profile.featured.map((look, index) => (
                  <Pressable
                    key={look.resultId}
                    role="button"
                    aria-label={`대표 룩 ${index + 1}`}
                    onPress={() =>
                      router.push({
                        pathname: "/user/[userId]/featured",
                        params: { userId, i: String(index) },
                      })
                    }
                    style={styles.featuredThumb}
                  >
                    <ServerPhoto uri={look.imageUrl} resizeMode="cover" style={styles.fill} />
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {showAll ? (
            <View role="tablist" style={styles.tabs}>
              {(
                [
                  ["all", "전체"],
                  ["lookbook", "룩북"],
                ] as const
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  role="tab"
                  aria-selected={tab === key}
                  onPress={() => setTab(key)}
                  style={tab === key ? styles.tabOn : styles.tabOff}
                >
                  <Text style={[styles.tabLabel, tab !== key && styles.tabLabelOff]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <View role="tablist" style={styles.tabs}>
              <View role="tab" aria-selected style={styles.tabOn}>
                <Text style={styles.tabLabel}>룩북</Text>
              </View>
            </View>
          )}
          {showAll && tab === "all" ? (
            !posts ? (
              postsFailed ? (
                <LoadFailed message={USER_POSTS_LOAD_FAILED} onRetry={() => void rereadPosts()} />
              ) : (
                <LoadingMark label={LIST_LOADING} />
              )
            ) : posts.posts.length === 0 ? (
              <Text style={styles.postsEmpty}>{USER_POSTS_EMPTY}</Text>
            ) : (
              <View testID="user-posts" style={styles.postGrid}>
                {posts.posts.map((post) => (
                  <Pressable
                    key={post.postId}
                    role="button"
                    aria-label={`${post.title} 게시물 보기`}
                    onPress={() => router.push({ pathname: "/post/[postId]", params: { postId: post.postId } })}
                    style={styles.postCell}
                  >
                    <ServerPhoto uri={post.imageUrl} resizeMode="cover" style={styles.fill} />
                  </Pressable>
                ))}
              </View>
            )
          ) : (
            <ProfileLookbooks lookbooks={profile.lookbooks} onWorn={(look) => worn.open(look.wornItems)} />
          )}
          {moreFailed && tab === "all" ? <MoreLoadFailed message={MORE_POSTS_FAILED} onRetry={loadMore} /> : null}
        </ScrollView>
      ) : null}
      <OverlaySheet visible={menuOpen} title="더 보기" onClose={() => setMenuOpen(false)}>
        <Pressable
          role="button"
          onPress={() => {
            setMenuOpen(false);
            setBlockOpen(true);
          }}
          style={styles.menuRow}
        >
          <Text style={styles.menuLabel}>이 사용자 차단</Text>
        </Pressable>
      </OverlaySheet>
      <ConfirmSheet
        visible={blockOpen}
        title="이 사용자를 차단할까요?"
        body="서로의 게시물이 보이지 않아요"
        action="차단하기"
        busy={blocking}
        onConfirm={() => void block()}
        onClose={() => setBlockOpen(false)}
      />
      {worn.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  deadTitle: { fontSize: 18, fontWeight: "700", color: COLOR.ink, textAlign: "center" },
  secondary: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLOR.neutral,
  },
  secondaryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  moreGlyph: { fontSize: 22, color: COLOR.ink, fontWeight: "700" },
  body: { paddingBottom: 48 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE.gutter,
    paddingTop: 8,
    gap: 16,
  },
  counts: { flex: 1, flexDirection: "row", justifyContent: "space-around" },
  count: { alignItems: "center", paddingVertical: 6, paddingHorizontal: 8 },
  countValue: { fontSize: 18, fontWeight: "700", color: COLOR.ink },
  countLabel: { fontSize: 13, color: COLOR.sub, marginTop: 2 },
  name: {
    marginTop: 12,
    paddingHorizontal: SPACE.gutter,
    fontSize: 18,
    fontWeight: "700",
    color: COLOR.ink,
  },
  bio: { marginTop: 6, paddingHorizontal: SPACE.gutter, fontSize: 15, lineHeight: 22, color: COLOR.ink },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, paddingHorizontal: SPACE.gutter },
  tag: { paddingHorizontal: 10, height: 30, borderRadius: 15, justifyContent: "center", backgroundColor: COLOR.neutral },
  tagLabel: { fontSize: 13, fontWeight: "700", color: COLOR.ink },
  links: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, marginTop: 10, paddingHorizontal: SPACE.gutter },
  link: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%", paddingVertical: 4 },
  linkLabel: { fontSize: 14, color: COLOR.ink, flexShrink: 1 },
  follow: { marginTop: 14, marginHorizontal: SPACE.gutter },
  featured: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 18,
    paddingHorizontal: SPACE.gutter,
  },
  featuredLabel: { fontSize: 13, color: COLOR.sub, width: 44 },
  featuredRow: { flex: 1, flexDirection: "row", gap: 8 },
  featuredThumb: {
    width: 72,
    aspectRatio: 3 / 4,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: COLOR.stage,
  },
  fill: { width: "100%", height: "100%" },
  tabs: { flexDirection: "row", marginTop: 20, borderBottomWidth: 1, borderBottomColor: COLOR.line },
  tabOn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: COLOR.ink,
    marginBottom: -1,
  },
  tabOff: { flex: 1, alignItems: "center", paddingVertical: 12 },
  tabLabel: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  tabLabelOff: { color: COLOR.sub, fontWeight: "500" },
  postsEmpty: { paddingVertical: 32, textAlign: "center", fontSize: 14, color: COLOR.sub },
  postGrid: { flexDirection: "row", flexWrap: "wrap", gap: 2, marginTop: 2 },
  postCell: { width: "33%", flexGrow: 1, maxWidth: "33.33%", aspectRatio: 3 / 4, backgroundColor: COLOR.stage },
  menuRow: { paddingVertical: 14 },
  menuLabel: { fontSize: 16, fontWeight: "600", color: COLOR.danger },
});
