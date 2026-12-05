// 공개 프로필 값(소개, 프로필 링크, 스타일 해시태그) 검사. 앱 「프로필 편집」, 「내 해시태그」 와 같은 규칙이다.
// API 는 Node 가 TypeScript 를 그대로 돌려 @nuno/profile 공개 면(확장자 없는 경로)을 실행 중에 import 하지 못한다.
// 그래서 규칙을 옮겨 두고, public-profile.test.ts 가 @nuno/profile 과 같은 값과 같은 판정인지 본다.

export const PUBLIC_BIO_MAX = 40;
export const PUBLIC_LINKS_MAX = 5;
export const PUBLIC_LINK_MAX_LENGTH = 200;
export const PUBLIC_STYLE_TAGS_MAX = 5;

/** 「좋아하는 스타일을 골라 주세요」 의 해시태그 목록. 이 밖의 글자는 받지 않는다 */
export const PUBLIC_STYLE_TAGS: readonly string[] = [
  "발레코어",
  "블록코어",
  "드뮤어룩",
  "현대코어",
  "무채색",
  "아메카지룩",
  "오피스룩",
  "직장인룩",
  "미니멀룩",
  "꾸안꾸",
  "올드머니",
  "고프코어",
  "캠퍼스룩",
  "러블리",
  "스트릿",
  "빈티지",
  "Y2K",
  "시티보이",
];

// 점으로 나뉜 이름 조각 둘 이상, 마지막 조각은 두 글자 이상의 글자. 빈 조각, @, 스킴의 콜론은 받지 않는다.
const LINK_PATTERN =
  /^(?:[a-z0-9가-힣](?:[a-z0-9가-힣-]*[a-z0-9가-힣])?\.)+[a-z가-힣]{2,}(?::\d{1,5})?(?:\/\S*)?$/i;

const normalizeLink = (raw: string) =>
  raw
    .trim()
    .replace(/^(?:https?:\/\/|www\.)+/i, "")
    .replace(/\/+$/, "");

/** 앞뒤 공백을 뺀 소개. 비우면 null, 상한을 넘으면 undefined. 이모지도 한 자로 센다 */
export function publicBio(value: string): string | null | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return [...trimmed].length <= PUBLIC_BIO_MAX ? trimmed : undefined;
}

/** 덜어 낸 꼴의 링크 목록이 저장할 수 있는 값인가 */
export function validPublicLinks(links: readonly string[]): boolean {
  if (links.length > PUBLIC_LINKS_MAX) return false;
  const keys = links.map((link) => link.toLowerCase());
  if (new Set(keys).size !== keys.length) return false;
  return links.every(
    (link) =>
      link.length <= PUBLIC_LINK_MAX_LENGTH && link === normalizeLink(link) && LINK_PATTERN.test(link),
  );
}

export interface PublicProfile {
  bio: string | null;
  links: string[];
  styleTags: string[];
}

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;

/** `PUT /v1/me/public-profile` 본문. 꼴이 하나라도 틀리면 null */
export function readPublicProfile(body: Record<string, unknown> | null): PublicProfile | null {
  if (!body) return null;
  const rawBio = body.bio === null || body.bio === undefined ? "" : body.bio;
  if (typeof rawBio !== "string") return null;
  const bio = publicBio(rawBio);
  if (bio === undefined) return null;
  const links = strings(body.links ?? []);
  if (!links || !validPublicLinks(links)) return null;
  const styleTags = strings(body.styleTags ?? []);
  if (
    !styleTags ||
    styleTags.length > PUBLIC_STYLE_TAGS_MAX ||
    new Set(styleTags).size !== styleTags.length ||
    !styleTags.every((tag) => PUBLIC_STYLE_TAGS.includes(tag))
  ) {
    return null;
  }
  return { bio, links, styleTags };
}
