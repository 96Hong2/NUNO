/** 「프로필 편집」 의 소개 글자 수 상한. 이모지도 한 자로 센다. */
export const BIO_MAX = 40;

/** 「프로필 편집」 의 프로필 링크 개수 상한. 칸 머리에 「N / 5」 로 보인다. */
export const PROFILE_LINKS_MAX = 5;

/** 프로필 링크 하나의 글자 수 상한(덜어 낸 뒤 기준). */
export const PROFILE_LINK_MAX_LENGTH = 200;

/** 소개와 프로필 링크. 이름과 해시태그는 `ProfileState` 에 있다. */
export interface ProfileDetails {
  bio: string | null;
  profileLinks: string[];
}

export type BioCheck = { ok: true; bio: string | null } | { ok: false };

/** 앞뒤 공백을 뺀 소개. 비우면 null 이고, BIO_MAX 자를 넘으면 받지 않는다. */
export function normalizeBio(value: string): BioCheck {
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, bio: null };
  return [...trimmed].length <= BIO_MAX ? { ok: true, bio: trimmed } : { ok: false };
}

/**
 * 링크는 주소 앞의 `http://`, `https://`, `www.` 과 끝의 `/` 를 뺀 꼴로 저장하고 보인다.
 * 두 번 덜어 내도 같은 값이 나온다. 그래야 「링크 추가」 가 받은 주소를 저장 직전 검사도 받는다.
 */
export function normalizeProfileLink(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:https?:\/\/|www\.)+/i, "")
    .replace(/\/+$/, "");
}

// 점으로 나뉜 이름 조각(영문, 숫자, 한글, 가운데 줄표) 둘 이상, 마지막 조각은 두 글자 이상의 글자.
// 빈 조각, @, 스킴의 콜론은 받지 않는다. 포트와 경로는 받는다.
const LINK_PATTERN =
  /^(?:[a-z0-9가-힣](?:[a-z0-9가-힣-]*[a-z0-9가-힣])?\.)+[a-z가-힣]{2,}(?::\d{1,5})?(?:\/\S*)?$/i;

/** 덜어 낸 꼴의 링크 하나가 저장할 수 있는 주소인가. */
function isProfileLink(link: string): boolean {
  return (
    link.length <= PROFILE_LINK_MAX_LENGTH &&
    link === normalizeProfileLink(link) &&
    LINK_PATTERN.test(link)
  );
}

export type ProfileLinkAdd =
  { ok: true; links: string[] } | { ok: false; reason: "empty" | "invalid" | "max" | "duplicate" };

/** 링크 하나를 더한다. 비었거나, 주소 꼴이 아니거나, 다섯 개가 찼거나, 이미 있으면 까닭을 낸다. */
export function addProfileLink(links: readonly string[], raw: string): ProfileLinkAdd {
  if (raw.trim() === "") return { ok: false, reason: "empty" };
  const link = normalizeProfileLink(raw);
  if (!isProfileLink(link)) return { ok: false, reason: "invalid" };
  if (links.length >= PROFILE_LINKS_MAX) return { ok: false, reason: "max" };
  const key = link.toLowerCase();
  if (links.some((saved) => saved.toLowerCase() === key)) return { ok: false, reason: "duplicate" };
  return { ok: true, links: [...links, link] };
}

/** 저장할 수 있는 링크 목록인가. 저장소가 저장 직전에 「링크 추가」 와 같은 규칙으로 한 번 더 본다. */
export function isValidProfileLinks(links: readonly string[]): boolean {
  if (links.length > PROFILE_LINKS_MAX) return false;
  const keys = links.map((link) => link.toLowerCase());
  if (new Set(keys).size !== keys.length) return false;
  return links.every(isProfileLink);
}
