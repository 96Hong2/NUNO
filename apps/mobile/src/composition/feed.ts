import {
  postDateLabel,
  postTryOnMessage,
  type FeedTab,
  type PostVisibility,
} from "@nuno/feed";
import { tryOnMessage, type PublicWornItem } from "@nuno/social";
import { apiRequest } from "../adapters/api-client";
import { systemClock } from "../adapters/system-clock";
import {
  canUseFeed,
  forgetSession,
  lastReadFeedOn,
  loadAccountVisibility,
  mayReadFeed,
  sessionToken,
} from "./account";
import { leaveChallenge } from "./challenge";
import { loadLooks } from "./lookbook";
import { UNNAMED_USER } from "./safety";
import { tryOnPublicLook, type TryOnOutcome } from "./social";

// 홈 피드, 얼굴 줄, 게시물 올리기, 게시물 상세, 댓글, 남의 프로필 게시물.
// 모두 2차 출시 범위이고 로그인했고 서버 피드 스위치가 켜졌을 때만 서버를 부른다.

export { canUseFeed, lastReadFeedOn };

/** 게시물 날짜 글자. 올해 올린 것이 아니면 연도를 붙인다 */
export function postDate(createdAt: string): string {
  return postDateLabel(new Date(createdAt), systemClock.now());
}

/** 피드 카드 한 장. T20 탐색, T21 찜, T23 챌린지가 같은 꼴을 쓴다. 그림은 결과 서명 주소다 */
export interface PostCard {
  postId: string;
  author: { userId: string; name: string; following: boolean; isMe: boolean };
  imageUrl: string;
  title: string;
  createdAt: string;
  commentCount: number;
  sponsored: boolean;
  /** 좋아요 수(활성 계정만)와 내가 눌렀는지 */
  likeCount: number;
  liked: boolean;
  /** 저장 수(활성 계정만)와 내가 저장했는지 */
  saveCount: number;
  saved: boolean;
}

export interface PostDetail extends PostCard {
  body: string;
  tags: string[];
  visibility: PostVisibility;
  wornItems: PublicWornItem[];
}

interface CardBody extends Omit<PostCard, "author"> {
  author: { userId: string; nickname: string | null; following: boolean; isMe: boolean };
}

const cardOf = (body: CardBody): PostCard => ({
  ...body,
  author: {
    userId: body.author.userId,
    name: body.author.nickname ?? UNNAMED_USER,
    following: body.author.following,
    isMe: body.author.isMe,
  },
});

/** 피드를 부를 수 있으면 세션 토큰, 아니면 null */
async function feedToken(): Promise<string | null> {
  const token = await sessionToken();
  if (!token || !(await mayReadFeed())) return null;
  return token;
}

async function signedOutOn401(status: number): Promise<void> {
  if (status === 401) await forgetSession();
}

export interface FeedPage {
  posts: PostCard[];
  nextCursor: string | null;
}

/** 「추천」, 「팔로잉」 한 쪽. 닫혔거나 읽지 못하면 null */
export async function loadFeed(tab: FeedTab, cursor: string | null): Promise<FeedPage | null> {
  const token = await feedToken();
  if (!token) return null;
  const query = `tab=${tab}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const result = await apiRequest<{ posts: CardBody[]; nextCursor: string | null }>(`/v1/feed?${query}`, {
    token,
  });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return { posts: result.data.posts.map(cardOf), nextCursor: result.data.nextCursor };
}

/**
 * 게시물 목록을 첫 쪽부터 pages 쪽까지 다시 받는다. 상세에서 숨기거나 차단하고 돌아온 화면이 그 카드를 빼면서도
 * 내려 둔 길이를 지키게 한다. 한 쪽이라도 못 받으면 null 이다. 받은 데까지만 주면 목록이 짧아져 보던 자리를 잃는다.
 */
export async function rereadPages<T extends { postId: string }, R extends object>(
  read: (cursor: string | null) => Promise<(R & { posts: T[]; nextCursor: string | null }) | null>,
  pages: number,
): Promise<(R & { posts: T[]; nextCursor: string | null }) | null> {
  const first = await read(null);
  if (!first) return null;
  const posts = [...first.posts];
  let cursor = first.nextCursor;
  for (let page = 1; page < pages && cursor; page += 1) {
    const next = await read(cursor);
    if (!next) return null;
    const known = new Set(posts.map((post) => post.postId));
    posts.push(...next.posts.filter((post) => !known.has(post.postId)));
    cursor = next.nextCursor;
  }
  return { ...first, posts, nextCursor: cursor };
}

/** 얼굴 줄 한 칸: 팔로우한 사람의 가장 최근 게시물 */
export interface FeedStory {
  postId: string;
  author: { userId: string; name: string };
  imageUrl: string;
}

export async function loadStories(): Promise<FeedStory[]> {
  const token = await feedToken();
  if (!token) return [];
  const result = await apiRequest<{
    stories: { postId: string; author: { userId: string; nickname: string | null }; imageUrl: string }[];
  }>("/v1/feed/stories", { token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return [];
  }
  return result.data.stories.map((story) => ({
    postId: story.postId,
    author: { userId: story.author.userId, name: story.author.nickname ?? UNNAMED_USER },
    imageUrl: story.imageUrl,
  }));
}

export type PostLoad =
  | { kind: "ready"; post: PostDetail }
  | { kind: "closed" }
  | { kind: "failed" };

/** 게시물 상세. 1차 출시 범위, 스위치 꺼짐, 로그인 전, 닫힌 게시물, 없는 게시물은 모두 closed 다 */
export async function loadPost(postId: string): Promise<PostLoad> {
  const token = await feedToken();
  if (!token) return { kind: "closed" };
  const result = await apiRequest<CardBody & Omit<PostDetail, keyof PostCard>>(
    `/v1/posts/${encodeURIComponent(postId)}`,
    { token },
  );
  if (result.ok) {
    const { body, tags, visibility, wornItems, ...card } = result.data;
    return { kind: "ready", post: { ...cardOf(card), body, tags, visibility, wornItems } };
  }
  await signedOutOn401(result.status);
  if (result.status === 404 || result.status === 503 || result.status === 401) return { kind: "closed" };
  return { kind: "failed" };
}

/** 「사진 고르기」 한 칸: 룩북에 저장한 서버 완성 룩. 같은 결과는 한 칸이다 */
export interface ComposeLook {
  lookId: string;
  resultId: string;
  imageUrl: string;
  /** 그 결과가 어느 룩북에서든 남에게 보인다 */
  resultPublic: boolean;
}

export interface ComposeSource {
  looks: ComposeLook[];
  /** 서버 룩 목록을 읽었다. 거짓이면 looks 가 비어도 룩이 없는 것이 아니다 */
  looksRead: boolean;
  /** 거짓이면 계정 공개 범위 때문에 남에게 보이지 않는다 */
  accountPublic: boolean;
}

/** 「게시물 올리기」 를 열 때 읽는 값. 피드가 닫혔으면 null */
export async function loadComposeSource(): Promise<ComposeSource | null> {
  if (!(await feedToken())) return null;
  const [shelf, visibility] = await Promise.all([loadLooks(), loadAccountVisibility()]);
  const seen = new Set<string>();
  const looks: ComposeLook[] = [];
  for (const book of shelf.allLooks) {
    if (book.kind !== "server" || seen.has(book.look.resultId)) continue;
    seen.add(book.look.resultId);
    looks.push({
      lookId: book.look.lookId,
      resultId: book.look.resultId,
      imageUrl: book.look.imageUrl,
      resultPublic: book.look.resultPublic,
    });
  }
  // 공개 범위를 읽지 못했으면(undefined) 「나만 보기」 라고 안내하지 않는다.
  const accountPublic = visibility === undefined || visibility === "public";
  return { looks, looksRead: shelf.serverRead, accountPublic };
}

export interface PostDraft {
  lookId: string;
  body: string;
  tags: string[];
  sponsored: boolean;
  visibility: PostVisibility;
  /** 「올리기」 를 다시 눌러도 같은 값이다. 서버가 같은 요청을 한 줄로 받는다 */
  clientRequestId: string;
  /** 「챌린지에 올리기」 를 켰으면 이번 주 챌린지 ID */
  challengeId?: string | null;
}

export type CreatePostOutcome = "created" | "too_many" | "closed" | "challenge_closed" | "failed";

export async function createPost(draft: PostDraft): Promise<CreatePostOutcome> {
  const token = await feedToken();
  if (!token) return "closed";
  const result = await apiRequest<{ postId: string }>("/v1/posts", { method: "POST", token, body: draft });
  if (result.ok) {
    // 와이어프레임처럼 한 번 올리면 꼬리표와 상관없이 참여 상태가 풀린다.
    leaveChallenge();
    return "created";
  }
  await signedOutOn401(result.status);
  if (result.status === 429) return "too_many";
  if (result.status === 409 && result.error === "challenge_closed") return "challenge_closed";
  if (result.status === 503) return "closed";
  return "failed";
}

/** 「게시물 삭제」, 「이 게시물 숨기기」. 서버가 받으면 true 다 */
// 내 글 지우기는 피드 스위치가 꺼진 동안에도 서버가 받으므로 세션 토큰만 본다.
export async function deletePost(postId: string): Promise<boolean> {
  return postAction(`/v1/posts/${encodeURIComponent(postId)}`, "DELETE", await sessionToken());
}
export async function hidePost(postId: string): Promise<boolean> {
  return postAction(`/v1/posts/${encodeURIComponent(postId)}/hide`, "POST", await feedToken());
}
export async function deleteComment(commentId: string): Promise<boolean> {
  return postAction(`/v1/comments/${encodeURIComponent(commentId)}`, "DELETE", await sessionToken());
}
export async function hideComment(commentId: string): Promise<boolean> {
  return postAction(`/v1/comments/${encodeURIComponent(commentId)}/hide`, "POST", await feedToken());
}

/** 게시물 좋아요 켜고 끄기. 서버가 받으면 true 다 */
export async function setPostLiked(postId: string, liked: boolean): Promise<boolean> {
  return postAction(`/v1/posts/${encodeURIComponent(postId)}/like`, liked ? "PUT" : "DELETE", await feedToken());
}
/** 댓글 좋아요 켜고 끄기. 서버가 받으면 true 다 */
export async function setCommentLiked(commentId: string, liked: boolean): Promise<boolean> {
  return postAction(`/v1/comments/${encodeURIComponent(commentId)}/like`, liked ? "PUT" : "DELETE", await feedToken());
}

/** 게시물 저장(북마크) 켜고 끄기. 서버가 받으면 true 다 */
export async function setPostSaved(postId: string, saved: boolean): Promise<boolean> {
  return postAction(`/v1/posts/${encodeURIComponent(postId)}/save`, saved ? "PUT" : "DELETE", await feedToken());
}

/** 「저장」 화면 「좋아요」, 「저장」 탭 한 쪽. total 은 첫 쪽 기준 전체 수다 */
export interface MarkedPostPage {
  posts: PostCard[];
  total: number | null;
  nextCursor: string | null;
}

/** 내가 저장한(saved) 또는 좋아요한(liked) 게시물 한 쪽. 닫혔거나 읽지 못하면 null */
export async function loadMarkedPosts(
  kind: "saved" | "liked",
  cursor: string | null,
  limit?: number,
): Promise<MarkedPostPage | null> {
  const token = await feedToken();
  if (!token) return null;
  const query = [cursor ? `cursor=${encodeURIComponent(cursor)}` : null, limit ? `limit=${limit}` : null]
    .filter(Boolean)
    .join("&");
  const result = await apiRequest<{ posts: CardBody[]; total: number | null; nextCursor: string | null }>(
    `/v1/me/${kind}-posts${query ? `?${query}` : ""}`,
    { token },
  );
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return { posts: result.data.posts.map(cardOf), total: result.data.total, nextCursor: result.data.nextCursor };
}

/** 마이 「내 게시물」 한 쪽. 「나만 보기」 로 올린 것도 있다. 닫혔거나 읽지 못하면 null */
export async function loadMyPosts(cursor: string | null): Promise<UserPostsPage | null> {
  return userPostsPage("/v1/me/posts", cursor);
}

/** 마이 「게시물 저장 N개」 의 N. 카드 한 장만 받아 전체 수를 읽는다. 닫혔거나 읽지 못하면 null */
export async function loadSavedPostCount(): Promise<number | null> {
  const page = await loadMarkedPosts("saved", null, 1);
  return page?.total ?? null;
}

async function postAction(path: string, method: "POST" | "PUT" | "DELETE", token: string | null): Promise<boolean> {
  if (!token) return false;
  const result = await apiRequest(path, { method, token });
  if (!result.ok) await signedOutOn401(result.status);
  return result.ok;
}

export interface PostComment {
  commentId: string;
  author: { userId: string; name: string };
  body: string;
  createdAt: string;
  isPostAuthor: boolean;
  /** 게시물 작성자가 이 남의 댓글에 좋아요를 눌렀는지 */
  authorLiked: boolean;
  isMine: boolean;
  likeCount: number;
  liked: boolean;
}

/** 댓글 목록. 닫혔거나 읽지 못하면 null */
export interface CommentPage {
  comments: PostComment[];
  /** 보는 사람에게 보이는 댓글 총수. 상세의 댓글 수와 같다 */
  total: number;
  nextCursor: string | null;
}

/** 댓글 한 쪽(최근 순). 닫혔거나 읽지 못하면 null */
export async function loadComments(postId: string, cursor: string | null = null): Promise<CommentPage | null> {
  const token = await feedToken();
  if (!token) return null;
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const result = await apiRequest<{
    total: number;
    nextCursor: string | null;
    comments: (Omit<PostComment, "author"> & { author: { userId: string; nickname: string | null } })[];
  }>(`/v1/posts/${encodeURIComponent(postId)}/comments${query}`, { token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return {
    total: result.data.total,
    nextCursor: result.data.nextCursor,
    comments: result.data.comments.map((row) => ({
      ...row,
      author: { userId: row.author.userId, name: row.author.nickname ?? UNNAMED_USER },
    })),
  };
}

/**
 * 룩북 크게 보기 「게시물 보기」: 그 완성 룩 결과로 올린 내 게시물 가운데 가장 최근 것의 ID.
 * 1차 출시 범위, 로그인 전, 피드 스위치 꺼짐에는 요청하지 않고 null 이다. 읽지 못해도 null 이다.
 */
export async function findMyPostForResult(resultId: string): Promise<string | null> {
  const token = await feedToken();
  if (!token) return null;
  const result = await apiRequest<{ postId: string | null }>(
    `/v1/me/posts/by-result/${encodeURIComponent(resultId)}`,
    { token },
  );
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return result.data.postId;
}

export type AddCommentOutcome = "sent" | "private" | "failed";

export async function addComment(postId: string, body: string): Promise<AddCommentOutcome> {
  const token = await feedToken();
  if (!token) return "failed";
  const result = await apiRequest(`/v1/posts/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    token,
    body: { body },
  });
  if (result.ok) return "sent";
  await signedOutOn401(result.status);
  if (result.error === "account_private") return "private";
  return "failed";
}

/** 지금 계정이 남의 게시물에 댓글을 달 수 있는지(「전체 공개」). 읽지 못하면 true 로 두고 서버가 막는다 */
export async function canCommentOnOthers(): Promise<boolean> {
  const visibility = await loadAccountVisibility();
  return visibility === undefined || visibility === "public";
}

/** 남의 프로필 「전체」 탭의 게시물 한 칸 */
export interface UserPostThumb {
  postId: string;
  imageUrl: string;
  title: string;
}

export interface UserPostsPage {
  /** 나에게 열린 전체 게시물 수 */
  count: number;
  posts: UserPostThumb[];
  nextCursor: string | null;
}

async function userPostsPage(path: string, cursor: string | null): Promise<UserPostsPage | null> {
  const token = await feedToken();
  if (!token) return null;
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const result = await apiRequest<UserPostsPage>(`${path}${query}`, { token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return result.data;
}

/** 남의 프로필 「게시물」 수와 「전체」 탭 한 쪽. 읽지 못하면 null */
export function loadUserPosts(userId: string, cursor: string | null): Promise<UserPostsPage | null> {
  return userPostsPage(`/v1/users/${encodeURIComponent(userId)}/posts`, cursor);
}

/**
 * 게시물 상세의 넓은 「트윈에 입혀 보기」. 남의 게시물은 「<이름>의 룩으로 바꿨어요」,
 * 내 게시물은 「<제목> 코디로 바꿨어요」 를 「코디」 무대에 남긴다.
 */
export function tryOnPost(post: PostDetail): Promise<TryOnOutcome> {
  return tryOnPublicLook(post.author.name, post.wornItems, (directCount) =>
    post.author.isMe ? postTryOnMessage(post.title, directCount) : tryOnMessage(post.author.name, directCount),
  );
}
