import { linkHost } from "./garment";

/** 옷장 두 칸. `mine` 은 「내 옷」(가진 옷), `wanted` 는 「담은 옷」(사고 싶은 옷)이다. */
export type ClosetKey = "mine" | "wanted";

export const CLOSET_LABELS: Record<ClosetKey, string> = { mine: "내 옷", wanted: "담은 옷" };

/** 옷장 기본 칸 수. 「내 옷」 과 「담은 옷」 을 합쳐 센다. 가입 전에는 이 수가 상한이다. */
export const CLOSET_SLOT_LIMIT = 100;

/** 「옷장 칸 추가」 한 번에 더하는 칸 수와 값. 서버 DB 함수의 상수와 같다. */
export const CLOSET_SLOT_PACK = 20;
export const CLOSET_SLOT_PRICE_GOLD = 4;

/** 옷 추가 시트와 옷 추가 완료 화면의 「내 옷장 N / 100칸」. limit 은 칸을 추가한 뒤의 상한이다. */
export function closetSlotsLabel(
  counts: { mine: number; wanted: number },
  limit: number = CLOSET_SLOT_LIMIT,
): string {
  return `내 옷장 ${counts.mine + counts.wanted} / ${limit}칸`;
}

/**
 * 옷장에 adding 벌을 더 넣을 자리가 있나. 담을 벌 수가 남은 칸보다 많으면 한 벌도 넣지 않는다.
 * 상한을 한 번도 받지 못했으면(null) 막지 않는다.
 */
export function closetHasRoom(used: number, limit: number | null, adding: number): boolean {
  return limit === null || used + adding <= limit;
}

/** 옷장이 찼을 때 뜨는 시트 제목 */
export function closetFullTitle(limit: number): string {
  return `옷장 ${limit}칸이 다 찼어요`;
}

/** 「4골드 사용」 이 끝나면 뜨는 알림 */
export function closetSlotsAddedMessage(used: number, limit: number): string {
  return `옷장 칸을 ${CLOSET_SLOT_PACK}칸 추가했어요. 내 옷장 ${used} / ${limit}칸`;
}

export interface ClosetSlotOfferRow {
  label: string;
  value: string;
}

/** 「옷장 칸 추가」 시트. 골드가 넉넉하면 가격과 「4골드 사용」, 모자라면 버튼 대신 부족한 골드 표다. */
export type ClosetSlotOfferView =
  | { kind: "buy"; rows: ClosetSlotOfferRow[]; button: string }
  | { kind: "short"; rows: ClosetSlotOfferRow[] };

export function closetSlotOfferView(balance: number): ClosetSlotOfferView {
  const price = `${CLOSET_SLOT_PRICE_GOLD}골드`;
  const mine = `${balance}골드`;
  if (balance >= CLOSET_SLOT_PRICE_GOLD) {
    return {
      kind: "buy",
      rows: [
        { label: "가격", value: price },
        { label: "내 골드", value: mine },
      ],
      button: `${price} 사용`,
    };
  }
  return {
    kind: "short",
    rows: [
      { label: "필요한 골드", value: price },
      { label: "내 골드", value: mine },
      { label: "부족한 골드", value: `${CLOSET_SLOT_PRICE_GOLD - balance}골드` },
    ],
  };
}

export function isClosetKey(value: unknown): value is ClosetKey {
  return value === "mine" || value === "wanted";
}

/** 「이 옷을 가지고 있나요?」 답에 따라 바뀌는 마지막 단추 글자. */
export function saveButtonLabel(closet: ClosetKey): string {
  return `${CLOSET_LABELS[closet]}에 담기`;
}

/**
 * 「담은 옷」 카드 판매처 자리 글. 남의 게시물에서 담은 옷이면 「<닉네임> 피드에서」 가 브랜드보다 먼저다.
 * 그다음 브랜드, 링크 주소 순이고 모두 없으면 null 이다.
 */
export function wantedSellerLabel(source: {
  brand: string | null;
  linkUrl: string | null;
  feedNickname: string | null;
}): string | null {
  if (source.feedNickname) return `${source.feedNickname} 피드에서`;
  if (source.brand) return source.brand;
  return source.linkUrl ? linkHost(source.linkUrl) : null;
}
