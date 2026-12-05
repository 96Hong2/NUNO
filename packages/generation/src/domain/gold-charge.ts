import { GOLD_WON } from "./generation";

// 골드 충전: 충전 칸, 결제 금액, 결제 뒤 구매 대조 판정, 충전과 복원 알림 글.
// 상품 ID 와 골드 수는 서버 상품표(apps/api/src/purchase/products.ts)와 같다.

/** 충전 칸의 골드 수. 작은 것부터 */
export const GOLD_PACKS = [20, 50, 100] as const;

export type GoldPack = (typeof GOLD_PACKS)[number];

/** 결제 뒤 구매 대조를 다시 부르는 간격 */
export const RECONCILE_INTERVAL_MS = 2_000;
/** 결제 뒤 이 시간이 지나도 확인되지 않으면 「골드 확인이 늦어지고 있어요」 다 */
export const RECONCILE_WINDOW_MS = 10_000;
/** 앱을 켤 때 이 날 수 안에 결제를 시도했으면 구매 대조를 한 번 부른다 */
export const LAUNCH_RECONCILE_DAYS = 7;

const DAY_MS = 86_400_000;

export const CHARGE_SHEET_TITLE = "얼마나 충전할까요?";
export const CHARGE_CHECKING = "결제를 확인하고 있어요";
export const CHARGE_CANCELLED = "결제가 취소됐어요. 골드는 그대로예요";
/** 충전 시트를 결제 없이 「닫기」 로 닫은 때 */
export const CHARGE_NOT_PAID = "결제하지 않았어요";
export const CHARGE_DELAYED = "골드 확인이 늦어지고 있어요";
export const CHARGE_SWITCH_OFF = "지금은 골드를 충전할 수 없어요. 잠시 후 다시 시도해 주세요";
export const CHARGE_START_FAILED = "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요";
export const RESTORE_NONE = "구매 내역을 확인했어요. 빠진 골드는 없어요";
export const RESTORE_FAILED = "구매 내역을 확인하지 못했어요. 잠시 후 다시 시도해 주세요";
/** 충전 시트와 「내 골드」 의 청약철회 안내 */
export const WITHDRAWAL_NOTICE = "쓰지 않은 골드는 결제 후 7일 안에 청약철회할 수 있어요";
/** 충전 시트 아래 「환불 요청 방법」 이 여는 Apple 문제 신고 페이지 */
export const REFUND_REQUEST_URL = "https://reportaproblem.apple.com";

/** 스토어 상품 ID: 「gold_50」 */
export function goldProductId(pack: GoldPack): string {
  return `gold_${pack}`;
}

/** 충전 칸의 원화: 「5,000원」 */
export function goldPackWon(pack: GoldPack): string {
  return `${String(pack * GOLD_WON).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}원`;
}

/** 충전 시트 결제 버튼: 「5,000원 결제하기」 */
export function chargePayLabel(pack: GoldPack): string {
  return `${goldPackWon(pack)} 결제하기`;
}

/** 모자란 골드를 채우는 가장 작은 칸. 모자란 골드가 없거나 가장 큰 칸보다 크면 끝 칸이다 */
export function defaultChargePack(need = 0): GoldPack {
  return GOLD_PACKS.find((pack) => pack >= need) ?? GOLD_PACKS[2];
}

/** 「옷장 칸 추가」 시트의 골드 부족 버튼: 「2골드 충전하고 계속하기」 */
export function chargeContinueLabel(need: number): string {
  return `${need}골드 충전하고 계속하기`;
}

/** 충전 알림. 충전은 확인됐는데 잔액을 읽지 못했으면(null) 잔액 없이 알린다 */
export function chargedMessage(pack: GoldPack, balance: number | null): string {
  return balance === null
    ? `${pack}골드를 충전했어요`
    : `${pack}골드를 충전했어요. 내 골드 ${balance}`;
}

/** 「구매 내역 복원」 이 끝난 알림. 새로 들어간 골드가 없으면 빠진 골드가 없다는 글이다 */
export function restoreMessage(granted: number, balance: number): string {
  return granted > 0 ? `빠진 ${granted}골드를 추가했어요. 내 골드 ${balance}` : RESTORE_NONE;
}

/** 구매 대조 응답(`POST /v1/purchases/reconcile`) */
export interface ReconcileReply {
  granted: number;
  pending: boolean;
  ownedByOther: boolean;
  sandboxLimit: boolean;
}

export type ChargeCheck = "charged" | "retry" | "delayed" | "failed";

/**
 * 결제 뒤 구매 대조 한 번의 판정. reply 가 null 이면 대조 요청이 실패한 것이다.
 * elapsedMs 는 첫 대조를 부른 때부터 이번 응답까지다. 다음 대조가 10초 안에 들면 다시 부른다.
 */
export function chargeCheckVerdict(reply: ReconcileReply | null, elapsedMs: number): ChargeCheck {
  if (reply === null || reply.ownedByOther) return "failed";
  if (reply.pending) {
    return elapsedMs + RECONCILE_INTERVAL_MS <= RECONCILE_WINDOW_MS ? "retry" : "delayed";
  }
  if (reply.sandboxLimit && reply.granted === 0) return "failed";
  return "charged";
}

/** 앱을 켤 때 구매 대조를 부를지. 마지막 결제 시도가 7일 안이면 부른다 */
export function launchReconcileDue(lastAttemptAt: string | null, now: Date): boolean {
  if (lastAttemptAt === null) return false;
  const at = Date.parse(lastAttemptAt);
  if (Number.isNaN(at)) return false;
  return now.getTime() - at <= LAUNCH_RECONCILE_DAYS * DAY_MS;
}
