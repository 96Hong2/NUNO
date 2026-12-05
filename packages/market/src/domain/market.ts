// 트윈 마켓의 장바구니 규칙, 카드 상태, 화면 문구. 상품과 값의 정본은 서버이고, 여기서는 받은 목록으로 계산만 한다.

export type MarketItemKind = "hair" | "makeup";

/** 서버가 준 판매 중인 상품 하나. id 는 `<종류>:<코드>` 다 */
export interface MarketItem {
  id: string;
  kind: MarketItemKind;
  code: string;
  priceGold: number;
  owned: boolean;
}

/** 칩 줄. 순서 그대로 보인다 */
export const MARKET_TABS: readonly { key: MarketItemKind; label: string }[] = [
  { key: "hair", label: "헤어" },
  { key: "makeup", label: "메이크업" },
];

export const MARKET_TITLE = "트윈 마켓";
export const MARKET_CARD_BODY = "헤어와 메이크업을 골라요";
export const MARKET_CARD_BUTTON = "둘러보기";
export const MARKET_TRYING = "입어 보는 중";
/** 입어 보는 중일 때 무대 단추. 누르면 입기 전 모습을 보이고 글자가 「적용 보기」 가 된다 */
export const MARKET_COMPARE = "전후 비교";
export const MARKET_COMPARE_OFF = "적용 보기";
/** 입어 보는 상품을 모두 벗기는 무대 단추와 그 뒤 알림 */
export const MARKET_TRY_RESET = "되돌리기";
export const MARKET_TRY_RESET_DONE = "되돌렸어요";
export const MARKET_EMPTY_LIST = "판매 중인 상품이 없어요";
/** 스위치가 꺼진 트윈 마켓. 마켓 화면, 장바구니, 구매 알림이 함께 쓴다 */
export const MARKET_CLOSED = "트윈 마켓을 지금 이용할 수 없어요";
export const MARKET_LOAD_FAILED = "트윈 마켓을 불러오지 못했어요. 잠시 후 다시 시도해 주세요";
export const CART_TITLE = "장바구니";
export const CART_EMPTY_LINE = "장바구니가 비어 있어요";
export const CART_EMPTY_BODY = "마켓 칸의 「담기」를 누르면 여기에 모여요";
export const CART_GO_MARKET = "마켓 보러 가기";
export const CART_NOTE = "구매한 꾸미기 상품은 모든 트윈에 쓸 수 있어요";
export const CART_SELECT_ALL = "전체 선택";
export const CART_DELETE_SELECTED = "선택 삭제";
export const CART_PICK_FIRST = "살 것을 골라 주세요";
export const CART_ADDED = "장바구니에 담았어요";
export const CART_REMOVED = "장바구니에서 삭제했어요";
export const MARKET_BUY = "구매하기";
/** 2차 홈 「추천」 의 마켓 상품 줄 */
export const MARKET_NEW_TITLE = "트윈 마켓 새 상품";
export const MARKET_GO = "마켓 가기 ›";
const MARKET_NEW_SIZE = 4;

/**
 * 홈 「트윈 마켓 새 상품」 줄의 상품. 받은 목록 순서(서버 진열 순서)를 새 상품 순서로 본다.
 * 이미 산 상품과 isDefault 가 참인 상품(보고 있는 트윈의 기본 머리)은 빼고,
 * 헤어와 메이크업을 헤어부터 번갈아 넷까지 고른다. 한쪽이 모자라면 다른 쪽으로 채운다.
 */
export function marketNewItems(
  items: readonly MarketItem[],
  isDefault: (item: MarketItem) => boolean,
): MarketItem[] {
  const open = items.filter((item) => !item.owned && !isDefault(item));
  const queues = MARKET_TABS.map((tab) => open.filter((item) => item.kind === tab.key));
  const picked: MarketItem[] = [];
  for (let turn = 0; picked.length < MARKET_NEW_SIZE && queues.some((queue) => queue.length > 0); turn += 1) {
    const next = queues[turn % queues.length]?.shift();
    if (next) picked.push(next);
  }
  return picked;
}

/**
 * 카드 단추. 「기본」 은 보고 있는 트윈의 기본 머리라 담을 수 없다.
 * 다른 트윈을 보며 담은 상품이면 「기본」 보다 「담았어요」 가 먼저라 마켓에서 뺄 수 있다.
 */
export type MarketCardButton = "담기" | "담았어요" | "보유" | "기본";

export function marketCardButton(
  item: Pick<MarketItem, "owned">,
  state: { inCart: boolean; isDefault: boolean },
): MarketCardButton {
  if (item.owned) return "보유";
  if (state.inCart) return "담았어요";
  return state.isDefault ? "기본" : "담기";
}

/**
 * 장바구니에 남길 상품 ID. 판매 중이고 아직 사지 않은 상품만 남기고 담은 순서를 지킨다.
 * 판매를 내렸거나 이미 산 상품은 빼야 할 ID 로 돌려준다.
 */
export function splitCart(
  cart: readonly string[],
  items: readonly MarketItem[],
): { keep: string[]; drop: string[] } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const keep: string[] = [];
  const drop: string[] = [];
  for (const id of cart) {
    const item = byId.get(id);
    if (!item || item.owned || keep.includes(id)) drop.push(id);
    else keep.push(id);
  }
  return { keep, drop };
}

/** 고른 상품의 개수와 지금 값의 합. 목록에 없는 ID 는 세지 않는다 */
export function cartTotal(
  ids: readonly string[],
  items: readonly MarketItem[],
): { count: number; total: number } {
  const byId = new Map(items.map((item) => [item.id, item]));
  let count = 0;
  let total = 0;
  for (const id of new Set(ids)) {
    const item = byId.get(id);
    if (!item) continue;
    count += 1;
    total += item.priceGold;
  }
  return { count, total };
}

/** 마켓 아래 줄 글자 */
export function cartLine(count: number, total: number): string {
  return count === 0 ? CART_EMPTY_LINE : `장바구니 ${count}개 ${total}골드`;
}

/** 장바구니 아래 단추 글자. 고른 줄이 없으면 누를 수 없다 */
export function cartBuyLabel(count: number, total: number): string {
  return count === 0 ? CART_PICK_FIRST : `${count}개 구매하기 ${total}골드`;
}

/** 「N개 선택」 */
export const cartSelectedLabel = (count: number): string => `${count}개 선택`;

/** 골드 사용 시트 제목 */
export const marketSheetTitle = (count: number): string => `꾸미기 ${count}개`;

/** 같은 상품 묶음인지. 묶음이 바뀌면 앱이 요청 ID 를 새로 만든다 */
export function sameItemSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

/** 구매 뒤 장바구니에서 지울 ID. 서버가 돌려준 보유 목록과 겹치는 것만 지운다 */
export function boughtFromCart(cart: readonly string[], owned: readonly string[]): string[] {
  const set = new Set(owned);
  return cart.filter((id) => set.has(id));
}

export type MarketPurchaseResult =
  | { kind: "bought"; owned: string[] }
  | { kind: "short" }
  | { kind: "alreadyOwned" }
  | { kind: "priceChanged" }
  | { kind: "closed" }
  | { kind: "signedOut" }
  | { kind: "unreachable" }
  | { kind: "failed" };

/** 서버 거절 코드와 HTTP 상태를 앱 결과로 바꾼다. 스위치 꺼짐(503)은 같은 요청 ID 로 다시 보내지 않는다 */
export function marketPurchaseRejection(
  status: number,
  error: string | null,
): MarketPurchaseResult {
  if (error === "insufficient_gold") return { kind: "short" };
  if (error === "already_owned") return { kind: "alreadyOwned" };
  if (error === "price_changed") return { kind: "priceChanged" };
  if (error === "switch_off") return { kind: "closed" };
  if (status === 401) return { kind: "signedOut" };
  if (status === 0 || status >= 500) return { kind: "unreachable" };
  return { kind: "failed" };
}

/** 같은 요청 ID 를 다음 누름에도 쓸지. 서버에 닿지 못했거나 5xx 면 앞 요청이 처리됐을 수 있다 */
export const keepsRequestId = (result: MarketPurchaseResult): boolean =>
  result.kind === "unreachable" || result.kind === "signedOut";

/** 구매 결과 알림. 시트를 이어 가는 결과(부족, 가입 전)는 알림이 없다 */
export function marketPurchaseMessage(result: MarketPurchaseResult): string | null {
  switch (result.kind) {
    case "bought":
      return "구매했어요. 모든 트윈에 쓸 수 있어요";
    case "alreadyOwned":
      return "이미 가진 꾸미기가 있어 장바구니에서 뺐어요";
    case "priceChanged":
      return "가격이 바뀌었어요. 장바구니를 다시 확인해 주세요";
    case "closed":
      return MARKET_CLOSED;
    case "unreachable":
    case "failed":
      return "구매하지 못했어요. 잠시 후 다시 시도해 주세요";
    default:
      return null;
  }
}

export type MarketOfferView =
  | { kind: "buy"; rows: { label: string; value: string }[]; button: string }
  | { kind: "short"; rows: { label: string; value: string }[]; need: number };

/** 골드 사용 시트 표. 잔액이 모자라면 「필요한 골드」, 「내 골드」, 「부족한 골드」 다 */
export function marketOfferView(total: number, balance: number): MarketOfferView {
  const price = `${total}골드`;
  const mine = `${balance}골드`;
  if (balance >= total) {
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
      { label: "부족한 골드", value: `${total - balance}골드` },
    ],
    need: total - balance,
  };
}
