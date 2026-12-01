import {
  hasSeenShareNotice,
  markShareNoticeSeen,
  openShareLinkCount,
  shareCardDates,
  shareCardState,
  shareRejectionOutcome,
  type ShareCardState,
  type ShareCreateOutcome,
  type ShareExpiryDays,
} from "@nuno/share";
import { apiRequest } from "../adapters/api-client";
import { copyText } from "../adapters/clipboard";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { canCreateShareLinks, forgetSession, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { loadBook } from "./lookbook";

// 공유 링크 만들기: 공유 전 안내를 봤는지(기기 표), 링크 만들기 요청과 복사, 화면에 보일 룩.

export { canCreateShareLinks };

/** 공유 전 안내를 이 기기에서 본 적이 있는지. 읽지 못하면 본 적 없는 것으로 보고 안내를 연다 */
export async function shareNoticeSeen(): Promise<boolean> {
  try {
    const { db } = await getDeviceDb();
    return await hasSeenShareNotice(db);
  } catch {
    return false;
  }
}

/** 공유 전 안내 화면을 연 순간 적는다 */
export async function markShareNoticeOpened(): Promise<void> {
  const { db } = await getDeviceDb();
  await markShareNoticeSeen(db, systemClock.now().toISOString());
}

/** 「링크를 만들까요?」 시트를 열 때 하나 만든다. 시트가 닫힐 때까지 같은 값을 보내 연타해도 링크는 1개다 */
export function newShareRequestId(): string {
  return uuidGenerator.next();
}

/** 「공유 링크 만들기」 화면의 룩 카드 */
export interface ShareLook {
  title: string;
  imageUrl: string;
  wornNames: string[];
}

/** 저장한 룩 하나. 가입 전이거나 그 룩이 없으면 null 이다 */
export async function loadShareLook(lookId: string): Promise<ShareLook | null> {
  const book = await loadBook("all");
  const found = book?.looks.find((look) => look.kind === "server" && look.key === lookId);
  if (!found || found.kind !== "server") return null;
  return {
    title: found.title,
    imageUrl: found.look.imageUrl,
    wornNames: found.look.wornItems
      .map((item) => item.name)
      .filter((name): name is string => typeof name === "string" && name.length > 0),
  };
}

/** 「만들고 복사하기」: 링크를 만들고 주소를 클립보드에 쓴다. 401 이면 기기 세션을 지우고 signed_out 이다 */
export async function createAndCopyShareLink(
  lookId: string,
  days: ShareExpiryDays,
  requestId: string,
): Promise<ShareCreateOutcome> {
  const token = await sessionToken();
  if (!token) return "signed_out";
  const result = await apiRequest<{ url: string }>("/v1/share-links", {
    method: "POST",
    token,
    body: { lookId, expiresInDays: days, clientRequestId: requestId },
  });
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return shareRejectionOutcome(result.status, result.error);
  }
  return (await copyText(result.data.url)) ? "copied" : "copy_failed";
}

/** 「내 공유 링크」 카드 하나. 제목은 그 룩의 룩북 제목이다 */
export interface MyShareLink {
  linkId: string;
  url: string;
  title: string;
  imageUrl: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  openCount: number;
  /** 불러온 시각 기준의 카드 상태와 날짜 줄 */
  state: ShareCardState;
  dates: string;
}

interface ListedShareLink {
  linkId: string;
  url: string;
  lookId: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  openCount: number;
  imageUrl: string | null;
}

/** 내가 만든 공유 링크(닫힌 것 포함). 가입 전이거나 서버를 읽지 못하면 null 이다 */
export async function loadMyShareLinks(): Promise<MyShareLink[] | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ links: ListedShareLink[] }>("/v1/share-links", { token });
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return null;
  }
  // 목록 응답에는 룩 제목이 없다. 룩북 「모든 룩」 에서 같은 룩 ID 의 제목을 찾는다.
  const book = await loadBook("all").catch(() => null);
  const titles = new Map<string, string>();
  for (const look of book?.looks ?? []) {
    if (look.kind === "server") titles.set(look.key, look.title);
  }
  const now = systemClock.now();
  return result.data.links.map(({ lookId, ...link }) => ({
    ...link,
    title: titles.get(lookId) ?? "",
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

/** 아직 열려 있는 링크 수(「설정」 줄 부제) */
export const openLinkCount = (links: readonly MyShareLink[]): number =>
  openShareLinkCount(links, systemClock.now());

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
  expiresAt: string;
  imageUrl: string;
  wornItems: { name: string; category: string | null }[];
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
  if (result.ok) return { kind: "ready", look: result.data };
  if (result.status === 401) {
    await forgetSession();
    return { kind: "signed_out" };
  }
  if (result.status === 404) return { kind: "closed" };
  return { kind: "failed" };
}
