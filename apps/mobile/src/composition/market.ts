import {
  addCartItem,
  boughtFromCart,
  listCartItems,
  marketPurchaseRejection,
  removeCartItems,
  splitCart,
  type MarketItem,
  type MarketPurchaseResult,
} from "@nuno/market";
import {
  isTwinHair,
  isTwinMakeup,
  PRESET_DEFAULT_HAIR,
  TWIN_HAIR_NAMES,
  TWIN_MAKEUP_NAMES,
  type PresetTwinKey,
} from "@nuno/twin";
import { apiRequest } from "../adapters/api-client";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import {
  canOpenTwinMarket,
  forgetSession,
  notifyAccountChanged,
  onAccountChange,
  sessionToken,
} from "./account";
import { getDeviceDb } from "./device-db";

// 트윈 마켓: 서버 상품 목록과 구매, 기기 장바구니. 상품 코드는 @nuno/twin 의 헤어, 메이크업 코드와 같다.

export { canOpenTwinMarket };

const now = () => systemClock.now().toISOString();

const listeners = new Set<() => void>();

/** 장바구니나 보유가 바뀌었다(담기, 삭제, 구매, 로그인). 마켓 머리 줄 배지가 다시 읽는다 */
export function onMarketChange(listener: () => void): () => void {
  listeners.add(listener);
  const off = onAccountChange(listener);
  return () => {
    listeners.delete(listener);
    off();
  };
}

function marketChanged(): void {
  for (const listener of listeners) listener();
}

/** 이 빌드가 그릴 수 있는 상품만 남긴다. 서버가 앱이 모르는 코드를 더해도 화면이 깨지지 않는다 */
function knownItem(item: MarketItem): boolean {
  return item.kind === "hair" ? isTwinHair(item.code) : isTwinMakeup(item.code);
}

/** 카드 아래 이름 */
export function marketItemName(item: Pick<MarketItem, "kind" | "code">): string {
  if (item.kind === "hair" && isTwinHair(item.code)) return TWIN_HAIR_NAMES[item.code];
  if (item.kind === "makeup" && isTwinMakeup(item.code)) return TWIN_MAKEUP_NAMES[item.code];
  return item.code;
}

/** 보고 있는 트윈의 기본 머리 상품인지. 그 카드는 「기본」 이고 담을 수 없다 */
export function isDefaultItem(
  item: Pick<MarketItem, "kind" | "code">,
  twin: PresetTwinKey,
): boolean {
  return item.kind === "hair" && PRESET_DEFAULT_HAIR[twin] === item.code;
}

export interface MarketState {
  items: MarketItem[];
  /** 판매 중이고 사지 않은, 담은 순서대로의 상품 ID */
  cart: string[];
  signedIn: boolean;
}

/**
 * 상품 목록과 장바구니. 스위치가 꺼졌으면 "closed", 목록을 받지 못하면 null 이다.
 * 이미 샀거나 판매를 내린 상품은 이때 기기 장바구니에서 지우고 머리 줄 배지가 다시 읽게 한다.
 */
export async function loadMarket(): Promise<MarketState | "closed" | null> {
  const token = await sessionToken();
  const result = await apiRequest<{ signedIn: boolean; items: MarketItem[] }>("/v1/market/items", {
    token,
  });
  if (!result.ok) return result.error === "switch_off" ? "closed" : null;
  const items = result.data.items.filter(knownItem);
  const { db } = await getDeviceDb();
  const { keep, drop } = splitCart(await listCartItems(db), items);
  if (drop.length > 0) {
    await removeCartItems(db, drop);
    marketChanged();
  }
  return { items, cart: keep, signedIn: result.data.signedIn };
}

/** 머리 줄 장바구니 배지 수. 목록 없이 기기 표만 센다 */
export async function cartCount(): Promise<number> {
  const { db } = await getDeviceDb();
  return (await listCartItems(db)).length;
}

export async function addToCart(itemId: string): Promise<void> {
  const { db } = await getDeviceDb();
  await addCartItem(db, itemId, now());
  marketChanged();
}

export async function removeFromCart(itemIds: readonly string[]): Promise<void> {
  const { db } = await getDeviceDb();
  await removeCartItems(db, itemIds);
  marketChanged();
}

export function newMarketRequestId(): string {
  return `market-${uuidGenerator.next()}`;
}

/**
 * 「M골드 사용」. 성공하면 서버가 돌려준 보유 목록과 겹치는 상품만 장바구니에서 지우고 골드를 다시 읽게 한다.
 * 401 이면 기기 세션을 지우고 signedOut 이다.
 */
export async function buyMarketItems(
  requestId: string,
  itemIds: readonly string[],
  expectedTotal: number,
): Promise<MarketPurchaseResult> {
  const token = await sessionToken();
  if (!token) return { kind: "signedOut" };
  const result = await apiRequest<{ owned: string[]; spent: number }>("/v1/market/purchases", {
    method: "POST",
    token,
    body: { requestId, itemIds, expectedTotal },
  });
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return marketPurchaseRejection(result.status, result.error);
  }
  const { db } = await getDeviceDb();
  await removeCartItems(db, boughtFromCart(await listCartItems(db), result.data.owned));
  notifyAccountChanged();
  marketChanged();
  return { kind: "bought", owned: result.data.owned };
}
