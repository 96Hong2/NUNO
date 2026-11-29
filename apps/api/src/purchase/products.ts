/** 골드 상품표. 스토어에 등록한 상품 ID 와 골드 수다. 1골드는 100원이고 보너스는 없다. */
export const GOLD_PRODUCTS: Readonly<Record<string, number>> = {
  gold_20: 20,
  gold_50: 50,
  gold_100: 100,
};

/** 모르는 상품이면 null. 이런 영수증은 골드를 넣지 않고 ignored 로 남긴다. */
export function goldOfProduct(productId: string): number | null {
  return Object.hasOwn(GOLD_PRODUCTS, productId) ? (GOLD_PRODUCTS[productId] ?? null) : null;
}
