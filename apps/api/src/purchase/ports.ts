/** 스토어 구매 한 건. 스토어 거래 ID 가 영수증의 대조 키다. */
export interface PurchaseRecord {
  storeTransactionId: string;
  productId: string;
  store: string;
  isSandbox: boolean;
  purchasedAt: Date;
}

/**
 * 한 사용자의 스토어 구매 목록. 운영은 RevenueCat 고객 조회, 개발과 e2e 는 가짜 구매 기록이다.
 * 환불은 이 목록으로 판정하지 않는다. 목록에서 빠진 구매를 환불로 보지 않는다.
 * 조회에 실패하면 던진다. 부르는 쪽은 그 대조를 건너뛴다.
 */
export interface PurchaseSource {
  purchasesOf(appUserId: string, now: Date): Promise<PurchaseRecord[]>;
}
