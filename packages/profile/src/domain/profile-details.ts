/** 「프로필 편집」 의 소개 글자 수 상한. 이모지도 한 자로 센다. */
export const BIO_MAX = 40;

/** 「프로필 편집」 의 프로필 링크 개수 상한. 칸 머리에 「N / 5」 로 보인다. */
export const PROFILE_LINKS_MAX = 5;

/** 소개와 프로필 링크. 이름과 해시태그는 `ProfileState` 에 있다. */
export interface ProfileDetails {
  bio: string | null;
  profileLinks: string[];
}

export type BioCheck = { ok: true; bio: string | null } | { ok: false };

/** 앞뒤 공백을 뺀 소개. 비우면 null 이고, 40자를 넘으면 받지 않는다. */
export function normalizeBio(value: string): BioCheck {
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, bio: null };
  return [...trimmed].length <= BIO_MAX ? { ok: true, bio: trimmed } : { ok: false };
}

/** 링크는 주소 앞의 `https://`, `www.` 과 끝의 `/` 를 뺀 꼴로 저장하고 보인다. */
export function profileLinkHost(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "");
}

const LINK_PATTERN = /^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/;

export type ProfileLinkAdd =
  | { ok: true; links: string[] }
  | { ok: false; reason: "empty" | "invalid" | "max" | "duplicate" };

/** 링크 하나를 더한다. 비었거나, 주소 꼴이 아니거나, 다섯 개가 찼거나, 이미 있으면 까닭을 낸다. */
export function addProfileLink(links: readonly string[], raw: string): ProfileLinkAdd {
  if (raw.trim() === "") return { ok: false, reason: "empty" };
  const host = profileLinkHost(raw);
  if (!LINK_PATTERN.test(host)) return { ok: false, reason: "invalid" };
  if (links.length >= PROFILE_LINKS_MAX) return { ok: false, reason: "max" };
  const key = host.toLowerCase();
  if (links.some((link) => link.toLowerCase() === key)) return { ok: false, reason: "duplicate" };
  return { ok: true, links: [...links, host] };
}

/** 저장할 수 있는 링크 목록인가. 저장소가 저장 직전에 한 번 더 본다. */
export function isValidProfileLinks(links: readonly string[]): boolean {
  if (links.length > PROFILE_LINKS_MAX) return false;
  const keys = links.map((link) => link.toLowerCase());
  if (new Set(keys).size !== keys.length) return false;
  return links.every((link) => link === profileLinkHost(link) && LINK_PATTERN.test(link));
}
