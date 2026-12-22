import { sortWishItems, type WishItem, type WishKind } from "@nuno/wishlist";
import { apiRequest } from "../adapters/api-client";
import {
  canUseWishlist,
  forgetSession,
  lastReadWishlistAccess,
  loadWishlistAccess,
  mayReadWishlist,
  onAccountChange,
  sessionToken,
  type WishlistAccess,
} from "./account";

// 찜: 서버 찜 목록, 넣기와 빼기, 찜한 사람 수. 옷장 「담은 옷」 과 다른 목록이라 기기 옷장은 건드리지 않는다.
// 2차 출시 범위이고 로그인했고 wishlist 스위치가 켜졌을 때만 서버를 부른다.

export { canUseWishlist, lastReadWishlistAccess, loadWishlistAccess, type WishlistAccess };

const listeners = new Set<() => void>();

/** 찜이 바뀌었거나 계정이 바뀌었다. 찜 탭, 시트, 상세, 마켓 하트가 다시 읽는다 */
export function onWishlistChange(listener: () => void): () => void {
  listeners.add(listener);
  const off = onAccountChange(listener);
  return () => {
    listeners.delete(listener);
    off();
  };
}

function wishlistChanged(): void {
  for (const listener of listeners) listener();
}

async function wishToken(): Promise<string | null> {
  const token = await sessionToken();
  if (!token || !(await mayReadWishlist())) return null;
  return token;
}

async function signedOutOn401(status: number): Promise<void> {
  if (status === 401) await forgetSession();
}

const itemPath = (kind: WishKind, key: string) =>
  `/v1/me/wishlist/${kind}/${encodeURIComponent(key)}`;

/** 내 찜 목록(최근 순). 닫혔거나 읽지 못하면 null */
export async function loadWishlist(): Promise<WishItem[] | null> {
  const token = await wishToken();
  if (!token) return null;
  const result = await apiRequest<{ items: WishItem[] }>("/v1/me/wishlist", { token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return sortWishItems(result.data.items.filter((item) => item.kind === "sample" || item.kind === "market"));
}

/** 찜한 기본 제공 옷 키. 닫혔거나 읽지 못하면 빈 모음이다 */
export async function loadWishedSampleKeys(): Promise<Set<string>> {
  const items = await loadWishlist();
  return new Set((items ?? []).filter((item) => item.kind === "sample").map((item) => item.key));
}

/** 하나 찜하기와 찜 해제. 서버가 받으면 true 다 */
export async function setWished(kind: WishKind, key: string, wished: boolean): Promise<boolean> {
  const token = await wishToken();
  if (!token) return false;
  const result = await apiRequest(itemPath(kind, key), { method: wished ? "PUT" : "DELETE", token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return false;
  }
  wishlistChanged();
  return true;
}

/** 입은 옷 시트 「찜 N」. 새로 찜한 수를 돌려준다. 실패하면 null */
export async function wishSamples(keys: readonly string[]): Promise<number | null> {
  const token = await wishToken();
  if (!token) return null;
  const result = await apiRequest<{ added: number; already: number }>("/v1/me/wishlist/batch", {
    method: "POST",
    token,
    body: { kind: "sample", keys },
  });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  wishlistChanged();
  return result.data.added;
}

export interface WishState {
  count: number;
  wished: boolean;
}

/** 상품 하나의 찜한 사람 수와 내가 찜했는지. 닫혔거나 읽지 못하면 null */
export async function loadWishState(kind: WishKind, key: string): Promise<WishState | null> {
  const token = await wishToken();
  if (!token) return null;
  const result = await apiRequest<WishState>(`/v1/wishlist/${kind}/${encodeURIComponent(key)}`, { token });
  if (!result.ok) {
    await signedOutOn401(result.status);
    return null;
  }
  return result.data;
}
