import {
  hasSeenShareNotice,
  markShareNoticeSeen,
  shareRejectionOutcome,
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
