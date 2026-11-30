import {
  chargeCheckVerdict,
  goldProductId,
  launchReconcileDue,
  RECONCILE_INTERVAL_MS,
  type GoldPack,
  type ReconcileReply,
} from "@nuno/generation";
import { apiRequest } from "../adapters/api-client";
import { exposeDevHook } from "../adapters/dev-hooks";
import { sessionStore } from "../adapters/session-store";
import { systemClock } from "../adapters/system-clock";
import { hasPurchaseGateway, notifyAccountChanged, sessionToken } from "./account";

// 골드 충전: 결제 시도 기록 → 결제 창 → 구매 대조. 골드는 서버가 스토어 구매 목록을 대조해 넣는다.
// 앱은 금액을 서버에 보내지 않는다. 상품 ID 와 스토어 거래 ID 만 보낸다.

/** 결제 창 한 번의 결과. purchased 의 transactionId 는 스토어 거래 ID 다 */
export type PurchaseResult =
  | { kind: "purchased"; transactionId: string }
  | { kind: "cancelled" }
  | { kind: "failed" };

/** 결제 포트. 웹 개발 빌드는 「시험 결제」 시트, 아이폰은 스토어 결제 창이다 */
export interface PurchaseGateway {
  purchase(productId: string): Promise<PurchaseResult>;
}

/** 「시험 결제」 시트를 열고 「결제하기」 면 true, 「취소」 면 false 를 준다. 화면이 넘긴다 */
export type TestPaymentPrompt = () => Promise<boolean>;

/** 가짜 구매가 구매 목록에 보이기까지의 지연. e2e 가 늦어짐을 볼 때 시험 함수로 바꾼다 */
let testPaymentDelayMs = 1_500;

/** 웹 개발 빌드에서만 e2e 시험 함수 `nunoSetTestPaymentDelay(ms)` 를 건다 */
export function exposeTestPaymentDelay(): void {
  exposeDevHook("nunoSetTestPaymentDelay", (ms) => {
    testPaymentDelayMs = ms;
    return Promise.resolve();
  });
}

/** 웹 개발 빌드의 가짜 결제. 「결제하기」 를 누르면 개발 전용 주소로 가짜 구매 한 건을 쓴다 */
function testPaymentGateway(token: string, prompt: TestPaymentPrompt): PurchaseGateway {
  return {
    async purchase(productId) {
      if (!(await prompt())) return { kind: "cancelled" };
      const result = await apiRequest<{ transactionId: string }>("/v1/dev/fake-purchases", {
        method: "POST",
        token,
        body: { productId, confirmDelayMs: testPaymentDelayMs },
      });
      return result.ok
        ? { kind: "purchased", transactionId: result.data.transactionId }
        : { kind: "failed" };
    },
  };
}

export type ChargeOutcome =
  /** balance 는 충전 뒤 잔액. 충전은 확인됐는데 잔액을 읽지 못했으면 null 이다 */
  | { kind: "charged"; pack: GoldPack; balance: number | null }
  | { kind: "cancelled" }
  | { kind: "delayed" }
  | { kind: "failed" }
  | { kind: "switchOff" }
  | { kind: "startFailed" }
  | { kind: "signedOut" };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function reconcile(token: string, transactionId?: string): Promise<ReconcileReply | null> {
  const result = await apiRequest<ReconcileReply>("/v1/purchases/reconcile", {
    method: "POST",
    token,
    body: transactionId === undefined ? {} : { transactionId },
  });
  return result.ok ? result.data : null;
}

async function goldBalance(token: string): Promise<number | null> {
  const result = await apiRequest<{ balance: number }>("/v1/gold", { token });
  return result.ok ? result.data.balance : null;
}

/**
 * 충전 한 번. 결제 창을 열기 직전에 결제 시도를 남기고, 결제가 끝나면 그 거래를 2초 간격으로 10초까지 대조한다.
 * onChecking 은 결제 창이 닫히고 대조를 시작할 때 부른다(「결제를 확인하고 있어요」).
 */
export async function chargeGold(
  pack: GoldPack,
  options: { promptTestPayment: TestPaymentPrompt; onChecking: () => void },
): Promise<ChargeOutcome> {
  const token = await sessionToken();
  if (!token) return { kind: "signedOut" };
  if (!hasPurchaseGateway()) return { kind: "startFailed" };
  const gateway = testPaymentGateway(token, options.promptTestPayment);
  const productId = goldProductId(pack);

  const attempt = await apiRequest("/v1/purchases/attempts", {
    method: "POST",
    token,
    body: { productId },
  });
  if (!attempt.ok) {
    if (attempt.error !== "switch_off") return { kind: "startFailed" };
    // 그사이 충전 스위치가 꺼졌다. 화면이 계정 값을 다시 읽어 충전 버튼을 숨긴다.
    notifyAccountChanged();
    return { kind: "switchOff" };
  }
  await sessionStore
    .writePurchaseAttemptAt(systemClock.now().toISOString())
    .catch(() => undefined);

  const purchase = await gateway.purchase(productId);
  if (purchase.kind === "cancelled") return { kind: "cancelled" };
  if (purchase.kind === "failed") return { kind: "startFailed" };

  options.onChecking();
  const startedAt = systemClock.now().getTime();
  for (;;) {
    const reply = await reconcile(token, purchase.transactionId);
    const verdict = chargeCheckVerdict(reply, systemClock.now().getTime() - startedAt);
    if (verdict === "retry") {
      await wait(RECONCILE_INTERVAL_MS);
      continue;
    }
    if (verdict !== "charged") return { kind: verdict };
    notifyAccountChanged();
    return { kind: "charged", pack, balance: await goldBalance(token) };
  }
}

export type RestoreOutcome = { kind: "restored"; granted: number; balance: number } | { kind: "failed" };

/** 「구매 내역 복원」: 그 계정의 구매 목록 전체를 대조한다. 충전 스위치와 상관없이 늘 연다 */
export async function restorePurchases(): Promise<RestoreOutcome> {
  const token = await sessionToken();
  if (!token) return { kind: "failed" };
  const reply = await reconcile(token);
  if (reply === null) return { kind: "failed" };
  if (reply.granted > 0) notifyAccountChanged();
  const balance = await goldBalance(token);
  return balance === null ? { kind: "failed" } : { kind: "restored", granted: reply.granted, balance };
}

/** 앱을 켤 때: 가입한 계정이 7일 안에 결제 창을 열었으면 구매 대조를 한 번 부른다. 실패해도 알리지 않는다 */
export async function reconcileOnLaunch(): Promise<void> {
  const token = await sessionToken();
  if (!token) return;
  const lastAttemptAt = await sessionStore.readPurchaseAttemptAt().catch(() => null);
  if (!launchReconcileDue(lastAttemptAt, systemClock.now())) return;
  const reply = await reconcile(token);
  if (reply && reply.granted > 0) notifyAccountChanged();
}
