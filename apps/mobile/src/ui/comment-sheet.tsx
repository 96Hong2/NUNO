import {
  COMMENT_BODY_MAX,
  COMMENT_DELETED,
  COMMENT_EMPTY,
  COMMENT_FAILED,
  COMMENT_HIDDEN,
  COMMENT_LOAD_FAILED,
  COMMENT_PRIVATE_NOTE,
  COMMENT_SENT,
  commentCountLabel,
  replyPrefix,
  MORE_COMMENTS_FAILED,
} from "@nuno/feed";
import { EMPTY_REPORT_DRAFT, reportOutcomeMessage, type ReportDraft } from "@nuno/safety";
import { useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInputInstance,
} from "react-native";
import {
  addComment,
  canCommentOnOthers,
  deleteComment,
  hideComment,
  loadComments,
  setCommentLiked,
  type PostComment,
} from "../composition/feed";
import { loadProfile } from "../composition/profile";
import { sendFeedReport } from "../composition/safety";
import { useAppToast } from "./app-toast";
import { CHERRY } from "./garment-card";
import { ConfirmSheet } from "./generate-sheets";
import { InitialAvatar } from "./initial-avatar";
import { LikeButton } from "./like-button";
import { HeartIcon } from "./line-icon";
import { LoadFailed, LoadingMark, MoreLoadFailed } from "./load-failed";
import { OverlaySheet } from "./overlay-sheet";
import { ReportSheet } from "./report-sheet";
import { COLOR } from "./theme";
import { useLike } from "./use-post-like";
import { Text } from "./text";
import { TextInput } from "./text-input";
import { KEYBOARD_SCROLL } from "./keyboard-scroll";

/** 댓글 줄 하트와 수. 누르면 켜고 끈다 */
function CommentLike({ comment }: { comment: PostComment }) {
  const like = useLike({ liked: comment.liked, likeCount: comment.likeCount }, comment, (liked) =>
    setCommentLiked(comment.commentId, liked),
  );
  return (
    <LikeButton
      liked={like.state.liked}
      count={like.state.likeCount}
      onPress={like.toggle}
      label={`${comment.author.name}의 댓글`}
      size={16}
      textColor={COLOR.sub}
    />
  );
}

/** 댓글 아래 작은 글자 단추를 누르는 범위. 이웃 단추와 겹치지 않게 옆은 간격의 절반이다 */
const ACTION_SLOP = { top: 11, bottom: 11, left: 8, right: 8 };

/**
 * 댓글 시트(화면 70% 높이). 제목 「댓글 N」, 최근 순 줄, 아래 입력 칸 「댓글 달기」 와 「보내기」.
 * 줄마다 하트와 좋아요 수, 「답글」(입력 칸을 「@이름 」 으로 채운다)과 「신고」, 내 댓글은 「삭제」(확인 시트를 거친다),
 * 내 게시물에 달린 남의 댓글은 「숨기기」 가 붙는다. 계정이 「전체 공개」 가 아니면 남의 게시물에는 입력 칸 대신 안내다.
 * 게시물 작성자가 좋아요를 누른 남의 댓글은 이름 줄 끝에 작성자 첫 글자 원, 작성자 이름, 작은 하트가 붙는다.
 * 입력 칸 왼쪽에는 내 이름 첫 글자 원이 있다.
 */
export function CommentSheet({
  visible,
  postId,
  myPost,
  postAuthorName,
  count,
  onCount,
  onAuthor,
  onClose,
}: {
  visible: boolean;
  postId: string;
  myPost: boolean;
  /** 게시물 작성자 이름. 작성자 좋아요 표시에 쓴다 */
  postAuthorName: string;
  /** 목록을 읽기 전 제목에 쓰는 댓글 수 */
  count: number;
  /** 목록을 다시 읽어 받은 보이는 댓글 총수 */
  onCount: (count: number) => void;
  onAuthor: (comment: PostComment) => void;
  onClose: () => void;
}) {
  const toast = useAppToast();
  const [rows, setRows] = useState<PostComment[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const nextCursor = useRef<string | null>(null);
  const loadingMore = useRef(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [canWrite, setCanWrite] = useState(true);
  const [removing, setRemoving] = useState<PostComment | null>(null);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState<PostComment | null>(null);
  const [draft, setDraft] = useState<ReportDraft>(EMPTY_REPORT_DRAFT);
  const input = useRef<TextInputInstance>(null);
  const [myName, setMyName] = useState("");

  // 첫 쪽을 다시 읽는다. 읽지 못하면 보이던 줄은 그대로 두고, 아직 줄이 없으면 읽기 실패를 보인다.
  const reload = async () => {
    const page = await loadComments(postId);
    if (!page) {
      setLoadFailed(true);
      return;
    }
    nextCursor.current = page.nextCursor;
    setLoadFailed(false);
    setMoreFailed(false);
    setRows(page.comments);
    setTotal(page.total);
    onCount(page.total);
  };

  const loadMore = async () => {
    const cursor = nextCursor.current;
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    const page = await loadComments(postId, cursor);
    loadingMore.current = false;
    if (nextCursor.current !== cursor) return;
    setMoreFailed(page === null);
    if (!page) return;
    nextCursor.current = page.nextCursor;
    setRows((current) => {
      const known = new Set((current ?? []).map((row) => row.commentId));
      return [...(current ?? []), ...page.comments.filter((row) => !known.has(row.commentId))];
    });
    setTotal(page.total);
  };

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 200 && !moreFailed) void loadMore();
  };

  useEffect(() => {
    if (!visible) return;
    setRows(null);
    setTotal(null);
    setLoadFailed(false);
    setMoreFailed(false);
    nextCursor.current = null;
    // 쓰던 댓글은 지우지 않는다. 시트 바깥을 잘못 눌러 닫아도 다시 열면 이어서 쓴다.
    void reload();
    void canCommentOnOthers().then(setCanWrite);
    // 기기 프로필을 못 읽으면 원은 「?」 로 둔다.
    void loadProfile()
      .then((profile) => setMyName(profile.displayName ?? ""))
      .catch(() => setMyName(""));
    // 시트를 열 때마다 다시 읽는다.
  }, [visible, postId]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const outcome = await addComment(postId, body);
    setSending(false);
    if (outcome === "sent") {
      setText("");
      toast.show(COMMENT_SENT);
      await reload();
      return;
    }
    if (outcome === "private") {
      setCanWrite(false);
      toast.show(COMMENT_PRIVATE_NOTE);
      return;
    }
    toast.show(COMMENT_FAILED);
  };

  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    const ok = await deleteComment(removing.commentId);
    setBusy(false);
    setRemoving(null);
    if (!ok) {
      toast.show("댓글을 삭제하지 못했어요. 다시 시도해 주세요");
      return;
    }
    toast.show(COMMENT_DELETED);
    await reload();
  };

  const hide = async (comment: PostComment) => {
    const ok = await hideComment(comment.commentId);
    if (!ok) {
      toast.show("댓글을 숨기지 못했어요. 다시 시도해 주세요");
      return;
    }
    toast.show(COMMENT_HIDDEN);
    await reload();
  };

  const sendReport = async () => {
    if (!reporting || busy) return;
    setBusy(true);
    const outcome = await sendFeedReport("comment", reporting.commentId, draft);
    setBusy(false);
    if (outcome !== "failed") setReporting(null);
    toast.show(reportOutcomeMessage(outcome, "comment"));
    if (outcome === "sent") await reload();
  };

  const reply = (comment: PostComment) => {
    setText(replyPrefix(comment.author.name));
    input.current?.focus();
  };

  const writable = myPost || canWrite;
  return (
    <>
      <OverlaySheet
        visible={visible && !reporting && !removing}
        title={commentCountLabel(total ?? count)}
        onClose={onClose}
        maxHeight="70%"
      >
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listBody}
          {...KEYBOARD_SCROLL}
          onScroll={onScroll}
          scrollEventThrottle={100}
        >
          {rows === null && loadFailed ? (
            <LoadFailed
              message={COMMENT_LOAD_FAILED}
              onRetry={() => {
                setLoadFailed(false);
                void reload();
              }}
            />
          ) : null}
          {rows === null && !loadFailed ? <LoadingMark label="댓글을 불러오는 중" /> : null}
          {rows !== null && rows.length === 0 ? <Text style={styles.empty}>{COMMENT_EMPTY}</Text> : null}
          {(rows ?? []).map((comment) => (
            <View key={comment.commentId} testID="comment-row" style={styles.row}>
              <InitialAvatar name={comment.author.name} size={36} />
              <View style={styles.rowBody}>
                <View style={styles.nameLine}>
                  <Pressable
                    role="button"
                    aria-label={`${comment.author.name} 프로필 보기`}
                    onPress={() => onAuthor(comment)}
                  >
                    <Text style={styles.name}>{comment.author.name}</Text>
                  </Pressable>
                  {comment.isPostAuthor ? <Text style={styles.authorMark}>작성자</Text> : null}
                  {comment.authorLiked ? (
                    <View
                      testID="comment-author-liked"
                      role="img"
                      aria-label={`${postAuthorName}님이 좋아한 댓글`}
                      style={styles.authorLiked}
                    >
                      <InitialAvatar name={postAuthorName} size={14} />
                      <Text style={styles.authorLikedName} numberOfLines={1}>
                        {postAuthorName}
                      </Text>
                      <HeartIcon color={CHERRY} filled size={10} />
                    </View>
                  ) : null}
                </View>
                <Text style={styles.body}>{comment.body}</Text>
                <View style={styles.actions}>
                  <CommentLike comment={comment} />
                  {!comment.isMine ? (
                    <Pressable role="button" aria-label={`${comment.author.name}에게 답글`} hitSlop={ACTION_SLOP} onPress={() => reply(comment)}>
                      <Text style={styles.action}>답글</Text>
                    </Pressable>
                  ) : null}
                  {comment.isMine ? (
                    <Pressable role="button" aria-label="내 댓글 삭제" hitSlop={ACTION_SLOP} onPress={() => setRemoving(comment)}>
                      <Text style={styles.action}>삭제</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      role="button"
                      aria-label={`${comment.author.name}의 댓글 신고`}
                      hitSlop={ACTION_SLOP}
                      onPress={() => {
                        setDraft(EMPTY_REPORT_DRAFT);
                        setReporting(comment);
                      }}
                    >
                      <Text style={styles.action}>신고</Text>
                    </Pressable>
                  )}
                  {myPost && !comment.isMine ? (
                    <Pressable
                      role="button"
                      aria-label={`${comment.author.name}의 댓글 숨기기`}
                      hitSlop={ACTION_SLOP}
                      onPress={() => void hide(comment)}
                    >
                      <Text style={styles.action}>숨기기</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          ))}
          {moreFailed ? <MoreLoadFailed message={MORE_COMMENTS_FAILED} onRetry={() => void loadMore()} /> : null}
        </ScrollView>
        {writable ? (
          <View style={styles.inputRow}>
            <View testID="comment-my-avatar">
              <InitialAvatar name={myName} size={28} />
            </View>
            <TextInput
              ref={input}
              value={text}
              onChangeText={setText}
              placeholder="댓글 달기"
              placeholderTextColor={COLOR.muted}
              maxLength={COMMENT_BODY_MAX}
              aria-label="댓글 달기"
              style={styles.input}
            />
            <Pressable
              role="button"
              aria-label="보내기"
              disabled={!text.trim() || sending}
              onPress={() => void send()}
              style={[styles.send, (!text.trim() || sending) && styles.sendIdle]}
            >
              <Text style={styles.sendLabel}>보내기</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.privateNote}>{COMMENT_PRIVATE_NOTE}</Text>
        )}
      </OverlaySheet>
      <ReportSheet
        visible={visible && reporting !== null}
        draft={draft}
        busy={busy}
        onChange={setDraft}
        onSend={() => void sendReport()}
        onClose={() => setReporting(null)}
      />
      <ConfirmSheet
        visible={visible && removing !== null}
        title="댓글을 삭제할까요?"
        action="삭제"
        danger
        busy={busy}
        onConfirm={() => void remove()}
        onClose={() => setRemoving(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 0, minHeight: 160 },
  listBody: { gap: 18, paddingBottom: 8 },
  empty: { fontSize: 14, color: COLOR.sub, textAlign: "center", paddingVertical: 32 },
  row: { flexDirection: "row", gap: 12 },
  rowBody: { flex: 1, gap: 4 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  authorMark: {
    fontSize: 11,
    fontWeight: "700",
    color: COLOR.sub,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: COLOR.neutral,
  },
  authorLiked: { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1 },
  authorLikedName: { fontSize: 12, color: COLOR.sub, flexShrink: 1 },
  body: { fontSize: 15, lineHeight: 21, color: COLOR.ink },
  actions: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 2 },
  action: { fontSize: 13, color: COLOR.sub, paddingVertical: 2 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: {
    flex: 1,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLOR.neutral,
    fontSize: 15,
    color: COLOR.ink,
  },
  send: { height: 44, paddingHorizontal: 16, borderRadius: 12, justifyContent: "center", backgroundColor: COLOR.ink },
  sendIdle: { backgroundColor: "#B9B5B0" },
  sendLabel: { fontSize: 14, fontWeight: "700", color: "#fff" },
  privateNote: { fontSize: 14, color: COLOR.sub, textAlign: "center", paddingVertical: 8 },
});
