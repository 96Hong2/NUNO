import {
  openShareLinkCount,
  shareCardDates,
  shareCardState,
  shareRejectionOutcome,
  shareWornLines,
  type ShareCardState,
  type ShareCreateOutcome,
} from "@nuno/share";
import { apiRequest } from "../adapters/api-client";
import { copyText } from "../adapters/clipboard";
import { openShareSheet } from "../adapters/share-sheet";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { canCreateShareLinks, canUseProfileFollow, forgetSession, sessionToken } from "./account";
import { loadBook } from "./lookbook";

// 공유하기: 저장한 룩의 링크를 만들어 시스템 공유 시트(웹은 복사)로 넘긴다. 「내 공유 링크」 와 받는 화면.

export { canCreateShareLinks };

/**
 * 「공유하기」: 링크를 만들고 앱은 시스템 공유 시트를, 웹은 링크 복사를 연다. 링크에는 만료가 없다.
 * 누를 때마다 요청 ID 를 새로 만든다. 401 이면 기기 세션을 지우고 signed_out 이다.
 */
export async function shareSavedLook(lookId: string): Promise<ShareCreateOutcome> {
  const token = await sessionToken();
  if (!token) return "signed_out";
  const result = await apiRequest<{ url: string }>("/v1/share-links", {
    method: "POST",
    token,
    body: { lookId, clientRequestId: uuidGenerator.next() },
  });
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return shareRejectionOutcome(result.status, result.error);
  }
  try {
    return await openShareSheet(result.data.url);
  } catch {
    // 링크는 만들었다. 시트를 열지 못했으면 「내 공유 링크」 에서 복사하게 한다.
    return "copy_failed";
  }
}

/** 「내 공유 링크」 카드 하나. 제목은 그 룩의 룩북 제목이다 */
export interface MyShareLink {
  linkId: string;
  url: string;
  title: string;
  imageUrl: string | null;
  createdAt: string;
  /** 만료가 있던 옛 링크만 값이 있다 */
  expiresAt: string | null;
  revokedAt: string | null;
  openCount: number;
  /** 입은 옷 이름. 한 줄에 하나씩 보이고 넷을 넘으면 「…」 로 줄인다 */
  wornLines: string[];
  /** 불러온 시각 기준의 카드 상태와 날짜 줄 */
  state: ShareCardState;
  dates: string;
}

interface ListedShareLink {
  linkId: string;
  url: string;
  lookId: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  openCount: number;
  imageUrl: string | null;
}

async function readShareLinks(): Promise<ListedShareLink[] | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ links: ListedShareLink[] }>("/v1/share-links", { token });
  if (result.ok) return result.data.links;
  if (result.status === 401) await forgetSession();
  return null;
}

/** 아직 열려 있는 공유 링크 수. 룩 제목이 필요 없어 룩북은 읽지 않는다. 가입 전이거나 서버를 읽지 못하면 null 이다 */
export async function loadOpenShareLinkCount(): Promise<number | null> {
  const links = await readShareLinks();
  return links ? openShareLinkCount(links, systemClock.now()) : null;
}

/** 내가 만든 공유 링크(닫힌 것 포함). 가입 전이거나 서버를 읽지 못하면 null 이다 */
export async function loadMyShareLinks(): Promise<MyShareLink[] | null> {
  const links = await readShareLinks();
  if (!links) return null;
  // 목록 응답에는 룩 제목과 입은 옷이 없다. 룩북 「모든 룩」 에서 같은 룩 ID 의 룩을 찾는다.
  const read = await loadBook("all").catch(() => null);
  const book = read === "unread" ? null : read;
  const looks = new Map<string, { title: string; worn: string[] }>();
  for (const look of book?.looks ?? []) {
    if (look.kind !== "server") continue;
    const worn = look.look.wornItems
      .map((item) => item.name)
      .filter((name): name is string => typeof name === "string" && name.length > 0);
    looks.set(look.key, { title: look.title, worn });
  }
  const now = systemClock.now();
  return links.map(({ lookId, ...link }) => ({
    ...link,
    title: looks.get(lookId)?.title ?? "",
    wornLines: shareWornLines(looks.get(lookId)?.worn ?? []),
    state: shareCardState(link, now),
    dates: shareCardDates(link, now),
  }));
}

/** 「공유 중지」 가 받아들여진 카드. 서버를 다시 읽지 않고 카드를 바로 닫힌 모습으로 바꾼다 */
export function revokedCard(link: MyShareLink): MyShareLink {
  const now = systemClock.now();
  const closed = { ...link, revokedAt: now.toISOString() };
  return { ...closed, state: shareCardState(closed, now), dates: shareCardDates(closed, now) };
}

/** 「공유 중지」. 이미 닫힌 링크여도 서버가 받으면 true 다 */
export async function revokeMyShareLink(linkId: string): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest(`/v1/share-links/${encodeURIComponent(linkId)}/revoke`, {
    method: "POST",
    token,
  });
  if (!result.ok && result.status === 401) await forgetSession();
  return result.ok;
}

/** 「링크 복사」 */
export const copyShareLink = (url: string): Promise<boolean> => copyText(url);

/** 앱 안 받는 화면의 룩. 입은 옷은 이름과 분류 코드만 온다 */
export interface SharedLook {
  title: string;
  imageUrl: string;
  wornItems: { name: string; category: string | null }[];
  /** 만든 사람. 주인 프로필이 열려 있고, 2차 출시 범위이고 profile_follow 가 켜졌을 때만 있다 */
  owner?: { userId: string; nickname: string | null };
}

/** 앱 안 받는 화면을 불러온 결과 */
export type SharedLookLoad =
  | { kind: "ready"; look: SharedLook }
  | { kind: "closed" }
  | { kind: "signed_out" }
  | { kind: "failed" };

/**
 * 받는 화면을 열 때마다 서버가 다섯 닫힘과 차단을 본다. 서버가 404 를 주면 closed 다(까닭은 알 수 없다).
 * 기기에 세션이 없거나 서버가 세션을 받지 않으면(401) signed_out 이다. 링크가 열려 있어도 로그인해야 본다.
 * 서버에 닿지 못했거나 그 밖의 오류면 failed 다.
 */
export async function loadSharedLook(linkToken: string): Promise<SharedLookLoad> {
  const token = await sessionToken();
  if (!token) return { kind: "signed_out" };
  const result = await apiRequest<SharedLook>(
    `/v1/share-links/${encodeURIComponent(linkToken)}/view`,
    { token },
  );
  if (result.ok) {
    const { owner, ...look } = result.data;
    return { kind: "ready", look: owner && (await canUseProfileFollow()) ? { ...look, owner } : look };
  }
  if (result.status === 401) {
    await forgetSession();
    return { kind: "signed_out" };
  }
  if (result.status === 404) return { kind: "closed" };
  return { kind: "failed" };
}
