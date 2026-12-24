import {
  commentCountLabel,
  POST_DELETED,
  POST_HIDDEN,
  postBodyBelowTitle,
  postWornSectionTitle,
  postWornSheetTitle,
  UNVIEWABLE_POST,
  wornInfoLabel,
} from "@nuno/feed";
import { AI_IMAGE_NOTE } from "@nuno/generation";
import { EMPTY_REPORT_DRAFT, reportOutcomeMessage, type ReportDraft } from "@nuno/safety";
import { FOLLOW_FAILED, TRY_ON_DIRECT_ONLY } from "@nuno/social";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  deletePost,
  hidePost,
  loadPost,
  postDate,
  setPostLiked,
  setPostSaved,
  tryOnPost,
  type PostDetail,
} from "../../src/composition/feed";
import { blockUser, sendFeedReport } from "../../src/composition/safety";
import { setFollowing } from "../../src/composition/social";
import { toastAboveFooter, useAppToast } from "../../src/ui/app-toast";
import { BookmarkButton } from "../../src/ui/bookmark-button";
import { CommentSheet } from "../../src/ui/comment-sheet";
import { FollowButton } from "../../src/ui/follow-button";
import { ConfirmSheet } from "../../src/ui/generate-sheets";
import { InitialAvatar } from "../../src/ui/initial-avatar";
import { LikeButton } from "../../src/ui/like-button";
import { CommentIcon, HeartIcon } from "../../src/ui/line-icon";
import { HashtagText } from "../../src/ui/hashtag-text";
import { LoadFailed } from "../../src/ui/load-failed";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { OverlaySheet } from "../../src/ui/overlay-sheet";
import { usePublicWornSheet } from "../../src/ui/public-worn-sheet";
import { ReportSheet } from "../../src/ui/report-sheet";
import { Spinner } from "../../src/ui/spinner";
import { COLOR, SPACE } from "../../src/ui/theme";
import { useDoubleTap, useLike } from "../../src/ui/use-post-like";
import { useSave } from "../../src/ui/use-post-save";
import { ServerPhoto } from "../../src/ui/server-photo";
import { Text } from "../../src/ui/text";
import { useShownEffect } from "../../src/ui/use-shown-effect";

const BODY_CLAMP_LINES = 2;
/** 사진을 두 번 눌렀을 때 가운데 하트를 보이는 시간 */
const BURST_MS = 600;
const BODY_LINE_HEIGHT = 22;

type State = { kind: "loading" } | { kind: "ready" } | { kind: "closed" } | { kind: "failed" };

// 게시물 상세(2차 출시). 머리 줄 「게시물」 과 「더 보기」, 작성자 줄(원, 이름, 날짜, 「팔로우」), 사진(「옷 정보 N」,
// 오른쪽 아래 흰 원 하트)과 사진 아래 「AI로 만든 이미지」, 하트, 댓글 수, 북마크와 저장 수 줄, 제목, 본문과 「더 보기」, 해시태그, 「댓글 N」,
// 아래 고정 「트윈에 입혀 보기」 차례다. 두 하트는 같은 좋아요다. 사진을 한 번 누르면 이 사진의 옷 시트,
// 두 번 누르면 좋아요(켜기만)와 가운데 하트다.
// 닫힌 게시물, 없는 게시물, 1차 출시 범위, 스위치 꺼짐은 모두 「볼 수 없는 게시물이에요」 다.
export default function PostDetailScreen() {
  const { postId } = useLocalSearchParams<{ postId: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width;
  const worn = usePublicWornSheet();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [post, setPost] = useState<PostDetail | null>(null);
  const [following, setFollowingState] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // 본문을 자르지 않고 그렸을 때의 줄 수. 두 줄을 넘을 때만 「더 보기」 를 붙인다.
  const [bodyLines, setBodyLines] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState<ReportDraft>(EMPTY_REPORT_DRAFT);
  const [busy, setBusy] = useState(false);
  const [trying, setTrying] = useState(false);
  const toastOffset = { bottom: toastAboveFooter(insets.bottom) };
  const like = useLike(
    { liked: post?.liked ?? false, likeCount: post?.likeCount ?? 0 },
    post,
    (liked) => (post ? setPostLiked(post.postId, liked) : Promise.resolve(false)),
    toastOffset,
  );
  const save = useSave(
    { saved: post?.saved ?? false, saveCount: post?.saveCount ?? 0 },
    post,
    (saved) => (post ? setPostSaved(post.postId, saved) : Promise.resolve(false)),
    toastOffset,
  );
  const [burst, setBurst] = useState(false);
  const burstTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (burstTimer.current) clearTimeout(burstTimer.current);
    },
    [],
  );

  const [attempt, setAttempt] = useState(0);
  useShownEffect(
    useCallback(() => {
      let live = true;
      void loadPost(postId).then((next) => {
        if (!live) return;
        if (next.kind === "ready") {
          setPost(next.post);
          setFollowingState(next.post.author.following);
          setState({ kind: "ready" });
        } else {
          // 돌아올 때의 다시 읽기가 실패하면 보던 게시물을 그대로 둔다.
          setState((now) => (next.kind === "failed" && now.kind === "ready" ? now : next));
        }
      });
      return () => {
        live = false;
      };
    }, [postId, attempt]),
  );
  const retry = () => {
    setState({ kind: "loading" });
    setAttempt((now) => now + 1);
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace("/home"));
  const goHome = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/home");
  };
  const openAuthor = (userId: string, isMe: boolean) =>
    isMe ? router.navigate("/my") : router.push({ pathname: "/user/[userId]", params: { userId } });

  const pressFollow = async () => {
    if (!post || followBusy) return;
    const next = !following;
    setFollowingState(next);
    setFollowBusy(true);
    const ok = await setFollowing(post.author.userId, next);
    setFollowBusy(false);
    if (!ok) {
      setFollowingState(!next);
      toast.show(FOLLOW_FAILED, undefined, toastOffset);
    }
  };

  const openWorn = () => {
    if (!post) return;
    worn.open(post.wornItems, {
      title: postWornSheetTitle,
      section: postWornSectionTitle,
      pickAll: true,
      fromFeed: post.author.isMe ? undefined : { userId: post.author.userId, nickname: post.author.name },
    });
  };
  const pressPhoto = useDoubleTap(openWorn, () => {
    like.likeByDoubleTap();
    setBurst(true);
    if (burstTimer.current) clearTimeout(burstTimer.current);
    burstTimer.current = setTimeout(() => setBurst(false), BURST_MS);
  });

  const tryOn = async () => {
    if (!post || trying) return;
    setTrying(true);
    try {
      const outcome = await tryOnPost(post);
      if (outcome === "direct_only") {
        toast.show(TRY_ON_DIRECT_ONLY, undefined, toastOffset);
        return;
      }
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/fitting/coordi");
    } catch {
      toast.show("트윈에 입히지 못했어요. 다시 눌러 주세요", undefined, toastOffset);
    } finally {
      setTrying(false);
    }
  };

  const sendReport = async () => {
    if (!post || busy) return;
    setBusy(true);
    const outcome = await sendFeedReport("post", post.postId, draft);
    setBusy(false);
    toast.show(reportOutcomeMessage(outcome), undefined, toastOffset);
    if (outcome === "failed") return;
    setReportOpen(false);
    // 바로 숨기는 사유였으면 이제 열리지 않는다.
    const again = await loadPost(post.postId);
    if (again.kind === "closed") setState({ kind: "closed" });
  };

  const hide = async () => {
    if (!post) return;
    setMenuOpen(false);
    if (!(await hidePost(post.postId))) {
      toast.show("게시물을 숨기지 못했어요. 다시 시도해 주세요", undefined, toastOffset);
      return;
    }
    toast.show(POST_HIDDEN);
    close();
  };

  const remove = async () => {
    if (!post || busy) return;
    setBusy(true);
    const ok = await deletePost(post.postId);
    setBusy(false);
    setDeleteOpen(false);
    if (!ok) {
      toast.show("게시물을 삭제하지 못했어요. 다시 시도해 주세요", undefined, toastOffset);
      return;
    }
    toast.show(POST_DELETED);
    close();
  };

  const block = async () => {
    if (!post || busy) return;
    setBusy(true);
    const outcome = await blockUser(post.author.userId);
    setBusy(false);
    if (outcome === "failed") {
      toast.show("차단하지 못했어요. 잠시 후 다시 시도해 주세요", undefined, toastOffset);
      return;
    }
    setBlockOpen(false);
    toast.show("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");
    close();
  };

  const photoHeight = Math.round((width * 4) / 3);
  const body = post ? postBodyBelowTitle(post.title, post.body) : null;
  const longBody = bodyLines > BODY_CLAMP_LINES;

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title="게시물"
        onBack={close}
        right={
          post && state.kind === "ready" ? (
            <Pressable role="button" aria-label="더 보기" onPress={() => setMenuOpen(true)} style={styles.more}>
              <Text style={styles.moreGlyph}>⋯</Text>
            </Pressable>
          ) : null
        }
      />
      {state.kind === "loading" ? (
        <View style={styles.center}>
          <Spinner aria-label="게시물을 불러오는 중" color={COLOR.ink} />
        </View>
      ) : null}
      {state.kind === "failed" ? (
        <View style={styles.center}>
          <LoadFailed message="게시물을 불러오지 못했어요" onRetry={retry} />
        </View>
      ) : null}
      {state.kind === "closed" ? (
        <View style={styles.center}>
          <Text role="heading" aria-level={2} style={styles.deadTitle}>
            {UNVIEWABLE_POST}
          </Text>
          <Pressable role="button" onPress={goHome} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>NUNO 둘러보기</Text>
          </Pressable>
        </View>
      ) : null}
      {post && state.kind === "ready" ? (
        <>
          <ScrollView testID="post-detail" contentContainerStyle={styles.body}>
            <View style={styles.author}>
              <Pressable
                role="button"
                aria-label={`${post.author.name} 프로필 보기`}
                onPress={() => openAuthor(post.author.userId, post.author.isMe)}
                style={styles.authorMain}
              >
                <InitialAvatar name={post.author.name} size={40} />
                <View>
                  <Text style={styles.authorName}>{post.author.name}</Text>
                  <Text style={styles.date}>
                    {postDate(post.createdAt)}
                    {post.sponsored ? <Text style={styles.sponsored}> 협찬</Text> : null}
                  </Text>
                </View>
              </Pressable>
              {post.author.isMe ? null : (
                <FollowButton
                  following={following}
                  variant="outline"
                  busy={followBusy}
                  onPress={() => void pressFollow()}
                />
              )}
            </View>
            <View style={{ width, height: photoHeight }}>
              <Pressable role="button" aria-label="이 사진의 옷 보기" onPress={pressPhoto} style={styles.fill}>
                <ServerPhoto uri={post.imageUrl} resizeMode="cover" style={styles.fill} />
              </Pressable>
              {burst ? (
                <View testID="like-burst" style={styles.burst} pointerEvents="none">
                  <HeartIcon color="#fff" filled size={88} />
                </View>
              ) : null}
              <View style={styles.photoActions}>
                <View style={styles.photoHeart}>
                  <LikeButton
                    liked={like.state.liked}
                    count={like.state.likeCount}
                    onPress={like.toggle}
                    label="사진"
                    size={22}
                    testID="post-photo-like"
                  />
                </View>
              </View>
              <Pressable
                role="button"
                aria-label={`${wornInfoLabel(post.wornItems.length)} 보기`}
                onPress={openWorn}
                style={styles.wornPill}
              >
                <Text style={styles.wornLabel}>{wornInfoLabel(post.wornItems.length)}</Text>
              </Pressable>
            </View>
            <Text style={styles.aiNote}>{AI_IMAGE_NOTE}</Text>
            <View style={styles.counts}>
              <LikeButton
                liked={like.state.liked}
                count={like.state.likeCount}
                onPress={like.toggle}
                hole={COLOR.canvas}
                size={22}
                textColor={COLOR.ink}
                testID="post-like"
              />
              <Pressable
                role="button"
                aria-label={`댓글 ${post.commentCount}개 보기`}
                onPress={() => setCommentsOpen(true)}
                style={styles.countButton}
              >
                <CommentIcon color={COLOR.ink} />
                <Text style={styles.countValue}>{post.commentCount}</Text>
              </Pressable>
              <BookmarkButton
                saved={save.state.saved}
                count={save.state.saveCount}
                onPress={save.toggle}
                size={24}
                testID="post-save"
              />
            </View>
            <Text role="heading" aria-level={2} style={styles.title}>
              {post.title}
            </Text>
            {body ? (
              <View style={styles.bodyRow}>
                <View>
                  <Text style={styles.bodyText} numberOfLines={expanded ? undefined : BODY_CLAMP_LINES}>
                    {body}
                  </Text>
                  <Text
                    aria-hidden
                    pointerEvents="none"
                    style={[styles.bodyText, styles.bodyMeasure]}
                    onLayout={(event) =>
                      setBodyLines(Math.round(event.nativeEvent.layout.height / BODY_LINE_HEIGHT))
                    }
                  >
                    {body}
                  </Text>
                </View>
                {longBody ? (
                  <Pressable role="button" onPress={() => setExpanded((now) => !now)}>
                    <Text style={styles.moreText}>{expanded ? "접기" : "더 보기"}</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {post.tags.length > 0 ? <HashtagText tags={post.tags} style={styles.tags} /> : null}
            <Pressable role="button" onPress={() => setCommentsOpen(true)} style={styles.commentLink}>
              <Text style={styles.commentLinkLabel}>{commentCountLabel(post.commentCount)}</Text>
            </Pressable>
          </ScrollView>
          <OverlayFooter style={styles.footer}>
            <Pressable role="button" disabled={trying} onPress={() => void tryOn()} style={styles.primary}>
              <Text style={styles.primaryLabel}>트윈에 입혀 보기</Text>
            </Pressable>
          </OverlayFooter>
        </>
      ) : null}
      <OverlaySheet visible={menuOpen} title="더 보기" onClose={() => setMenuOpen(false)}>
        {post?.author.isMe ? (
          <Pressable
            role="button"
            onPress={() => {
              setMenuOpen(false);
              setDeleteOpen(true);
            }}
            style={styles.menuRow}
          >
            <Text style={[styles.menuLabel, styles.danger]}>게시물 삭제</Text>
          </Pressable>
        ) : (
          <>
            <Pressable
              role="button"
              onPress={() => {
                setMenuOpen(false);
                setDraft(EMPTY_REPORT_DRAFT);
                setReportOpen(true);
              }}
              style={styles.menuRow}
            >
              <Text style={styles.menuLabel}>이 게시물 신고하기</Text>
            </Pressable>
            <Pressable role="button" onPress={() => void hide()} style={styles.menuRow}>
              <Text style={styles.menuLabel}>이 게시물 숨기기</Text>
            </Pressable>
            <Pressable
              role="button"
              onPress={() => {
                setMenuOpen(false);
                setBlockOpen(true);
              }}
              style={styles.menuRow}
            >
              <Text style={[styles.menuLabel, styles.danger]}>이 사용자 차단</Text>
            </Pressable>
          </>
        )}
      </OverlaySheet>
      <ConfirmSheet
        visible={deleteOpen}
        title="게시물을 삭제할까요?"
        body="댓글도 함께 지워져요. 룩북의 룩은 그대로 남아요"
        action="삭제"
        danger
        busy={busy}
        onConfirm={() => void remove()}
        onClose={() => setDeleteOpen(false)}
      />
      <ConfirmSheet
        visible={blockOpen}
        title="이 사용자를 차단할까요?"
        body="서로의 게시물이 보이지 않아요"
        action="차단하기"
        busy={busy}
        onConfirm={() => void block()}
        onClose={() => setBlockOpen(false)}
      />
      <ReportSheet
        visible={reportOpen}
        draft={draft}
        busy={busy}
        onChange={setDraft}
        onSend={() => void sendReport()}
        onClose={() => setReportOpen(false)}
      />
      {post ? (
        <CommentSheet
          visible={commentsOpen}
          postId={post.postId}
          myPost={post.author.isMe}
          postAuthorName={post.author.name}
          count={post.commentCount}
          onCount={(count) => setPost((current) => (current ? { ...current, commentCount: count } : current))}
          onAuthor={(comment) => {
            setCommentsOpen(false);
            openAuthor(comment.author.userId, comment.isMine);
          }}
          onClose={() => setCommentsOpen(false)}
        />
      ) : null}
      {worn.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  aiNote: { marginTop: 6, paddingHorizontal: SPACE.gutter, fontSize: 11, color: COLOR.sub },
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
  body: { paddingBottom: 24 },
  author: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.gutter,
    paddingVertical: 10,
  },
  authorMain: { flexDirection: "row", alignItems: "center", gap: 10 },
  authorName: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  date: { fontSize: 13, color: COLOR.sub },
  sponsored: { fontSize: 13, color: COLOR.sub, fontWeight: "700" },
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  wornPill: {
    position: "absolute",
    left: 12,
    bottom: 12,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  wornLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  burst: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  photoActions: { position: "absolute", right: 12, bottom: 12, alignItems: "center", gap: 10 },
  photoHeart: {
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  counts: { flexDirection: "row", gap: 16, paddingHorizontal: SPACE.gutter, paddingTop: 12 },
  countButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 },
  countValue: { fontSize: 15, fontWeight: "600", color: COLOR.ink },
  title: { marginTop: 8, paddingHorizontal: SPACE.gutter, fontSize: 17, fontWeight: "700", color: COLOR.ink },
  bodyRow: { marginTop: 6, paddingHorizontal: SPACE.gutter, gap: 2 },
  bodyText: { fontSize: 15, lineHeight: BODY_LINE_HEIGHT, color: COLOR.ink },
  bodyMeasure: { position: "absolute", top: 0, left: 0, right: 0, opacity: 0 },
  moreText: { fontSize: 14, color: COLOR.muted, alignSelf: "flex-end" },
  tags: { marginTop: 8, paddingHorizontal: SPACE.gutter, fontSize: 14, color: COLOR.sub },
  commentLink: { marginTop: 10, paddingHorizontal: SPACE.gutter, paddingVertical: 4, alignSelf: "flex-start" },
  commentLinkLabel: { fontSize: 14, color: COLOR.sub },
  footer: { backgroundColor: COLOR.canvas },
  primary: { height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: COLOR.ink },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "700" },
  menuRow: { paddingVertical: 14 },
  menuLabel: { fontSize: 16, fontWeight: "600", color: COLOR.ink },
  danger: { color: COLOR.danger },
});
