// 게시물 올리기와 댓글 본문 검사, 게시물 제목 만들기. 앱 「게시물 올리기」, 댓글 시트와 같은 규칙이다.
// API 는 Node 가 TypeScript 를 그대로 돌려 @nuno/feed 공개 면을 실행 중에 import 하지 못한다.
// 그래서 규칙을 옮겨 두고, post-input.test.ts 가 @nuno/feed 와 같은 값과 같은 판정인지 본다.

import { UUID } from "../generation/routes.ts";

export const POST_BODY_MAX = 300;
export const POST_TAGS_MAX = 5;
export const POST_TAG_MAX_LENGTH = 20;
export const POST_TITLE_MAX = 40;
export const COMMENT_BODY_MAX = 300;
export const DEFAULT_POST_TITLE = "오늘의 코디";
export const DEFAULT_POST_TAG = "오늘의코디";
export const POST_VISIBILITIES: readonly string[] = ["public", "followers", "only_me"];
const CLIENT_REQUEST_ID_MAX = 128;

/** 글자 수는 Postgres char_length 와 같이 코드 포인트로 센다 */
const length = (value: string) => Array.from(value).length;

/** 게시물 제목: 글의 첫 문장(마침표나 줄바꿈 앞)을 40자까지. 비면 「오늘의 코디」 */
export function postTitleFrom(body: string): string {
  const first = (body.split(/[.\n]/)[0] ?? "").trim();
  if (first.length === 0) return DEFAULT_POST_TITLE;
  return Array.from(first).slice(0, POST_TITLE_MAX).join("").trim();
}

/** 태그 하나: 1~20자, 빈칸과 # 없음 */
export function validPostTag(tag: unknown): tag is string {
  return (
    typeof tag === "string" &&
    length(tag) >= 1 &&
    length(tag) <= POST_TAG_MAX_LENGTH &&
    !/[\s#]/.test(tag)
  );
}

export interface PostInput {
  lookId: string;
  title: string;
  body: string;
  tags: string[];
  sponsored: boolean;
  visibility: string;
  clientRequestId: string;
  /** 「챌린지에 올리기」 를 켰으면 이번 주 챌린지 ID, 아니면 null */
  challengeId: string | null;
}

/**
 * `POST /v1/posts` 본문. 꼴이 틀리면 null(400), 룩 ID 꼴만 틀리면 lookId 가 빈 글자(404)다.
 * 태그가 없으면 「오늘의코디」 하나를 붙인다. challengeId 는 없거나 null 이거나 UUID 다.
 */
export function readPostInput(raw: Record<string, unknown> | null): PostInput | null {
  if (!raw) return null;
  const body = typeof raw.body === "string" ? raw.body.trim() : raw.body === undefined ? "" : null;
  if (body === null || length(body) > POST_BODY_MAX) return null;
  const tags = raw.tags === undefined ? [] : raw.tags;
  if (!Array.isArray(tags) || tags.length > POST_TAGS_MAX || !tags.every(validPostTag)) return null;
  if (typeof raw.sponsored !== "boolean" && raw.sponsored !== undefined) return null;
  if (typeof raw.visibility !== "string" || !POST_VISIBILITIES.includes(raw.visibility)) return null;
  const clientRequestId = raw.clientRequestId;
  if (
    typeof clientRequestId !== "string" ||
    clientRequestId.length === 0 ||
    clientRequestId.length > CLIENT_REQUEST_ID_MAX
  ) {
    return null;
  }
  const challengeId = raw.challengeId ?? null;
  if (challengeId !== null && (typeof challengeId !== "string" || !UUID.test(challengeId))) return null;
  const lookId = typeof raw.lookId === "string" && UUID.test(raw.lookId) ? raw.lookId : "";
  return {
    lookId,
    title: postTitleFrom(body),
    body,
    tags: tags.length > 0 ? [...new Set(tags)] : [DEFAULT_POST_TAG],
    sponsored: raw.sponsored === true,
    visibility: raw.visibility,
    clientRequestId,
    challengeId: challengeId === null ? null : challengeId.toLowerCase(),
  };
}

/** 댓글 본문: 앞뒤 공백을 지운 1~300자. 아니면 null */
export function readCommentBody(raw: Record<string, unknown> | null): string | null {
  const body = typeof raw?.body === "string" ? raw.body.trim() : "";
  return length(body) >= 1 && length(body) <= COMMENT_BODY_MAX ? body : null;
}
