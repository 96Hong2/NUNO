// 홈 피드, 게시물 올리기, 게시물 상세, 댓글 시트의 순수 규칙과 화면 문구.
// 글과 태그 상한, 제목 만들기는 서버 `apps/api/src/feed/post-input.ts` 와 같다(그 파일의 시험이 비교한다).

import { toKstDateString } from "@nuno/clock";

export const POST_BODY_MAX = 300;
export const POST_TAGS_MAX = 5;
export const POST_TAG_MAX_LENGTH = 20;
export const POST_TITLE_MAX = 40;
export const COMMENT_BODY_MAX = 300;
export const DEFAULT_POST_TITLE = "오늘의 코디";
export const DEFAULT_POST_TAG = "오늘의코디";
/** 피드 한 쪽 게시물 수. 서버 `FEED_PAGE_SIZE` 와 같다 */
export const FEED_PAGE_SIZE = 20;

export type FeedTab = "recommended" | "following";
export const FEED_TABS: readonly { key: FeedTab; label: string }[] = [
  { key: "recommended", label: "추천" },
  { key: "following", label: "팔로잉" },
];

export type PostVisibility = "public" | "followers" | "only_me";
/** 「글 쓰기」 공개 범위 칩. 처음 값은 「전체 공개」 다 */
export const POST_VISIBILITIES: readonly { key: PostVisibility; label: string }[] = [
  { key: "public", label: "전체 공개" },
  { key: "followers", label: "팔로워만" },
  { key: "only_me", label: "나만 보기" },
];

export const UNVIEWABLE_POST = "볼 수 없는 게시물이에요";
export const POST_COMPOSE_CLOSED = "지금은 게시물을 올릴 수 없어요";
export const PICK_LOOK_FIRST = "룩을 하나 골라 주세요";
export const NO_SERVER_LOOKS = "룩북에 저장한 완성 룩이 없어요";
export const POST_UPLOADED = "올렸어요";
export const POST_UPLOADING = "올리는 중";
export const POST_LEAVE_TITLE = "올리지 않고 나갈까요?";
export const POST_LEAVE_NOTE = "쓰던 글은 사라져요";
export const POST_UPLOAD_FAILED = "게시물을 올리지 못했어요. 다시 시도해 주세요";
export const POST_TOO_MANY = "오늘은 게시물을 더 올릴 수 없어요";
export const POST_DELETED = "게시물을 삭제했어요";
export const POST_HIDDEN = "게시물을 숨겼어요";
export const COMMENT_SENT = "댓글을 남겼어요";
export const COMMENT_DELETED = "댓글을 삭제했어요";
export const COMMENT_HIDDEN = "댓글을 숨겼어요";
export const COMMENT_FAILED = "댓글을 남기지 못했어요. 다시 시도해 주세요";
export const COMMENT_EMPTY = "첫 댓글을 남겨 보세요";
export const COMMENT_LOAD_FAILED = "댓글을 불러오지 못했어요";
/** 목록을 내리다 다음 쪽을 받지 못했을 때 목록 끝의 안내 줄 */
export const MORE_COMMENTS_FAILED = "댓글을 더 불러오지 못했어요";
export const MORE_POSTS_FAILED = "게시물을 더 불러오지 못했어요";
export const COMMENT_PRIVATE_NOTE = "댓글은 계정 공개 범위가 「전체 공개」일 때 남길 수 있어요";
export const ACCOUNT_PRIVATE_POST_NOTE = "계정 공개 범위가 「나만 보기」라 이 게시물은 나만 볼 수 있어요";
export const PRIVATE_LOOK_POST_NOTE = "게시물로 올리면 룩북 공개 범위와 상관없이 이 룩이 보여요";
export const POST_BODY_PLACEHOLDER = "오늘 코디 이야기를 적어 주세요";
export const POST_TAGS_PLACEHOLDER = "#태그 (띄어쓰기로 구분)";
export const USER_POSTS_EMPTY = "아직 올린 게시물이 없어요";
/** 마이 메뉴 행과 그 화면의 제목 */
export const MY_POSTS_LABEL = "내 게시물";
export const MY_POSTS_CLOSED = "지금은 내 게시물을 볼 수 없어요";
export const USER_POSTS_LOAD_FAILED = "게시물을 불러오지 못했어요";

/** 피드 빈 상태 글. 「팔로잉」 은 와이어프레임 「S02 홈」 빈 상태 글이다 */
export function emptyFeedText(tab: FeedTab): string {
  return tab === "recommended" ? "아직 올라온 게시물이 없어요" : "팔로우한 유저의 글이 아직 없어요";
}

/** 빈 「팔로잉」 아래 단추. 누르면 탐색 「유저」 칸이 열린다 */
export const FOLLOWING_EMPTY_ACTION = "유저 찾아보기";

const length = (value: string) => Array.from(value).length;

/** 게시물 제목: 글의 첫 문장(마침표나 줄바꿈 앞)을 40자까지. 비면 「오늘의 코디」 */
export function postTitleFrom(body: string): string {
  const first = (body.split(/[.\n]/)[0] ?? "").trim();
  if (first.length === 0) return DEFAULT_POST_TITLE;
  return Array.from(first).slice(0, POST_TITLE_MAX).join("").trim();
}

/**
 * 게시물 상세의 본문 칸에 보일 글. 글이 한 문장뿐이라 제목과 같으면(끝의 마침표만 다르면) null 이다.
 * 제목 바로 아래 같은 문장이 두 번 보이지 않게 한다.
 */
export function postBodyBelowTitle(title: string, body: string): string | null {
  const plain = body.trim().replace(/\.+$/, "").trim();
  return plain.length === 0 || plain === title.trim() ? null : body;
}

export type PostTagsParse = { ok: true; tags: string[] } | { ok: false; message: string };

/**
 * 태그 칸 글자를 태그로 나눈다. 띄어쓰기로 나누고 `#` 은 지운다. 같은 태그는 한 번만 센다.
 * 5개, 한 개 20자를 넘으면 그 까닭의 알림 글을 준다.
 */
export function parsePostTags(raw: string): PostTagsParse {
  const tags = [
    ...new Set(
      raw
        .split(/\s+/)
        .map((word) => word.replace(/#/g, ""))
        .filter((word) => word.length > 0),
    ),
  ];
  if (tags.length > POST_TAGS_MAX) return { ok: false, message: `태그는 ${POST_TAGS_MAX}개까지 넣을 수 있어요` };
  if (tags.some((tag) => length(tag) > POST_TAG_MAX_LENGTH)) {
    return { ok: false, message: `태그는 ${POST_TAG_MAX_LENGTH}자까지 쓸 수 있어요` };
  }
  return { ok: true, tags };
}

/** 해시태그 줄 글자. 「#출근룩 #니트」 */
export function hashtagLine(tags: readonly string[]): string {
  return tags.map((tag) => `#${tag}`).join(" ");
}

/** 게시물 날짜 글자. 한국 날짜로 「10월 8일」 이고, 올해 올린 것이 아니면 「2045년 10월 8일」 이다 */
export function postDateLabel(instant: Date, now: Date): string {
  const [year, month, day] = toKstDateString(instant).split("-");
  const label = `${Number(month)}월 ${Number(day)}일`;
  return year === toKstDateString(now).slice(0, 4) ? label : `${year}년 ${label}`;
}

export function commentCountLabel(count: number): string {
  return `댓글 ${Math.max(0, count)}`;
}

export function wornInfoLabel(count: number): string {
  return `옷 정보 ${count}`;
}

/** 이 사진의 옷 시트 제목과 구역 제목 */
export function postWornSheetTitle(count: number): string {
  return `이 사진의 옷 ${count}`;
}
export function postWornSectionTitle(count: number): string {
  return `게시자가 등록한 옷 ${count}`;
}

/** 큰 판 장 수, 넘기는 간격, 손으로 민 뒤 멈추는 시간 */
export const HERO_SIZE = 5;
export const HERO_INTERVAL_MS = 4_000;
export const HERO_PAUSE_MS = 6_000;

/** 큰 판 다음 장. 끝에서 다음은 처음이다 */
export function heroNext(index: number, count: number): number {
  if (count <= 0) return 0;
  return (index + 1) % count;
}

/** 큰 판 오른쪽 위 「2/5」 */
export function heroPageLabel(index: number, count: number): string {
  return `${index + 1}/${count}`;
}

/**
 * 내 게시물의 넓은 「트윈에 입혀 보기」 알림. 「나의 룩으로 바꿨어요」 대신 홈 추천 코디와 같이 제목을 쓴다.
 * 직접 등록한 옷을 뺐으면 그 벌 수를 붙인다(남의 룩 알림과 같은 꼴).
 */
export function postTryOnMessage(title: string, directCount: number): string {
  const base = `${title} 코디로 바꿨어요`;
  return directCount > 0 ? `${base}. 직접 등록한 옷 ${directCount}벌은 빼고 입혔어요` : base;
}

/** 「글 쓰기」 공개 범위 칩 아래 안내. 계정이 「전체 공개」 가 아니면 나만 보인다는 것을 먼저 알린다 */
export function composeNotes(input: { accountPublic: boolean; lookPublic: boolean }): string[] {
  const notes: string[] = [];
  if (!input.accountPublic) notes.push(ACCOUNT_PRIVATE_POST_NOTE);
  if (!input.lookPublic) notes.push(PRIVATE_LOOK_POST_NOTE);
  return notes;
}

/** 「답글」 을 누르면 입력 칸에 채우는 글자 */
export function replyPrefix(name: string): string {
  return `@${name} `;
}
