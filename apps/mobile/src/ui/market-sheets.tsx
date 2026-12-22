import { chargeContinueLabel } from "@nuno/generation";
import {
  CART_NOTE,
  keepsRequestId,
  marketOfferView,
  marketPurchaseMessage,
  marketSheetTitle,
  sameItemSet,
  type MarketPurchaseResult,
} from "@nuno/market";
import { isSignedIn, signInNotice } from "@nuno/safety";
import { useRef, useState, type ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { canDevSignIn, loadAccount, signInWithTestAccount } from "../composition/account";
import { buyMarketItems, newMarketRequestId } from "../composition/market";
import { useAppToast } from "./app-toast";
import { GENERATE_CHERRY, JoinSheet } from "./generate-sheets";
import { useGoldCharge } from "./gold-charge";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";

const GOLD_UNREAD = "골드를 불러오지 못했어요. 잠시 후 다시 시도해 주세요";

// 웹 Modal 은 닫히는 움직임이 끝나야 빠진다. 옷장 칸 시트와 같은 까닭으로 웹에서는 움직임 없이 닫는다.
const LAYER_ANIMATION = Platform.OS === "web" ? "none" : "fade";

type Step =
  | { kind: "join" }
  | { kind: "offer"; balance: number; chargeOn: boolean }
  | { kind: "charging" }
  | null;

interface Order {
  itemIds: string[];
  total: number;
}

interface MarketPurchase {
  /** 장바구니 「N개 구매하기 M골드」. 가입 전이면 가입 시트, 아니면 골드 사용 시트를 연다 */
  start: (itemIds: readonly string[], total: number) => void;
  sheets: ReactNode;
}

/**
 * 장바구니 결제: (가입 전이면 가입 시트) → 「꾸미기 N개」 골드 사용 시트 → (모자라면 충전하고 계속하기) → 알림.
 * onEnd 는 구매가 서버 답으로 끝났을 때(성공, 이미 보유, 가격 바뀜, 스위치 꺼짐) 부른다. 화면은 목록을 다시 읽는다.
 */
export function useMarketPurchase(onEnd: (result: MarketPurchaseResult) => void): MarketPurchase {
  const toast = useAppToast();
  const charge = useGoldCharge();
  const [step, setStep] = useState<Step>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const order = useRef<Order | null>(null);
  // 「M골드 사용」 의 요청 ID. 서버에 닿지 못했거나 5xx 면 같은 상품 묶음을 다시 살 때 같은 ID 를 보낸다.
  // 상품 묶음이 바뀌면 새로 만든다. 같은 ID 로 다른 상품을 보내지 않는다.
  const pending = useRef<{ id: string; itemIds: string[] } | null>(null);

  const run = async (task: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const close = () => setStep(null);
  const fail = (message: string) => {
    close();
    toast.show(message);
  };

  const offer = async () => {
    const account = await loadAccount();
    if (!account.signedIn) {
      setStep({ kind: "join" });
      return;
    }
    if (!account.gold) {
      fail(GOLD_UNREAD);
      return;
    }
    setStep({ kind: "offer", balance: account.gold.balance, chargeOn: account.chargeOn });
  };

  const start = (itemIds: readonly string[], total: number) =>
    void run(async () => {
      order.current = { itemIds: [...itemIds], total };
      await offer();
    });

  const signIn = () =>
    void run(async () => {
      const outcome = await signInWithTestAccount();
      const notice = signInNotice(outcome);
      if (outcome === "failed") {
        fail(notice ?? "");
        return;
      }
      if (notice) toast.show(notice);
      if (!isSignedIn(outcome)) return;
      await offer();
    });

  const buy = () =>
    void run(async () => {
      const current = order.current;
      if (!current) return;
      if (!pending.current || !sameItemSet(pending.current.itemIds, current.itemIds)) {
        pending.current = { id: newMarketRequestId(), itemIds: current.itemIds };
      }
      const result = await buyMarketItems(pending.current.id, current.itemIds, current.total);
      if (!keepsRequestId(result)) pending.current = null;
      if (result.kind === "short") {
        // 그사이 골드가 줄었으면 다시 읽은 잔액으로 부족한 골드 표를 보인다.
        // 잔액이 값 이상인데도 거절됐으면(환불로 유상 잔액이 음수) 같은 시트를 다시 열지 않고 알린다.
        const account = await loadAccount();
        if (!account.gold) fail(GOLD_UNREAD);
        else if (marketOfferView(current.total, account.gold.balance).kind === "buy") {
          fail(marketPurchaseMessage({ kind: "failed" }) ?? "");
        } else {
          setStep({ kind: "offer", balance: account.gold.balance, chargeOn: account.chargeOn });
        }
        return;
      }
      if (result.kind === "signedOut") {
        setStep({ kind: "join" });
        return;
      }
      close();
      order.current = null;
      const message = marketPurchaseMessage(result);
      if (message) toast.show(message);
      onEnd(result);
    });

  // 「N골드 충전하고 계속하기」: 충전이 끝나면 구매를 이어 간다. 결제 없이 닫으면 골드 사용 시트로 돌아온다.
  const chargeAndContinue = (need: number) => {
    setStep({ kind: "charging" });
    charge.open({
      need,
      onEnd: (end) => {
        if (end.kind === "charged") {
          buy();
          return false;
        }
        if (end.kind === "closed") {
          void offer();
          return;
        }
        close();
      },
    });
  };

  const current = order.current;
  const sheets = (
    <Modal
      visible={step !== null}
      transparent
      animationType={LAYER_ANIMATION}
      onRequestClose={close}
    >
      <View style={styles.layer}>
        <JoinSheet
          visible={step?.kind === "join"}
          title="골드를 쓰려면 가입해요"
          body="가입은 무료예요. 닫아도 장바구니는 이 휴대폰에 그대로 남아요"
          devSignIn={canDevSignIn()}
          busy={busy}
          onDevSignIn={signIn}
          onClose={close}
        />
        {step?.kind === "offer" && current ? (
          <MarketOfferSheet
            count={current.itemIds.length}
            total={current.total}
            balance={step.balance}
            busy={busy}
            onBuy={buy}
            onCharge={step.chargeOn ? chargeAndContinue : undefined}
            onClose={close}
          />
        ) : null}
        {charge.sheets}
      </View>
    </Modal>
  );
  return { start, sheets };
}

/** 「꾸미기 N개」. 모자라면 표 아래 「N골드 충전하고 계속하기」 다. onCharge 가 없으면(충전 스위치 꺼짐) 표만 보인다 */
function MarketOfferSheet({
  count,
  total,
  balance,
  busy,
  onBuy,
  onCharge,
  onClose,
}: {
  count: number;
  total: number;
  balance: number;
  busy: boolean;
  onBuy: () => void;
  onCharge?: (need: number) => void;
  onClose: () => void;
}) {
  const view = marketOfferView(total, balance);
  return (
    <OverlaySheet visible title={marketSheetTitle(count)} onClose={onClose}>
      <Text style={styles.body}>{CART_NOTE}</Text>
      <View style={styles.table}>
        {view.rows.map((row, index) => {
          const strong = view.kind === "short" && index === view.rows.length - 1;
          return (
            <View key={row.label} style={styles.row}>
              <Text style={styles.rowLabel}>{row.label}</Text>
              <Text style={[styles.rowValue, strong && styles.rowValueStrong]}>{row.value}</Text>
            </View>
          );
        })}
      </View>
      {view.kind === "buy" ? (
        <Pressable
          role="button"
          disabled={busy}
          onPress={onBuy}
          style={[styles.primary, styles.cherryFill, busy && styles.busy]}
        >
          <Text style={styles.primaryLabel}>{view.button}</Text>
        </Pressable>
      ) : null}
      {view.kind === "short" && onCharge ? (
        <Pressable
          role="button"
          disabled={busy}
          onPress={() => onCharge(view.need)}
          style={[styles.primary, styles.inkFill, busy && styles.busy]}
        >
          <Text style={styles.primaryLabel}>{chargeContinueLabel(view.need)}</Text>
        </Pressable>
      ) : null}
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1 },
  body: { fontSize: 15, lineHeight: 22, color: SUB },
  table: { gap: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowLabel: { fontSize: 14, color: SUB },
  rowValue: { fontSize: 14, fontWeight: "600", color: INK },
  rowValueStrong: { fontSize: 16, fontWeight: "700" },
  primary: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  inkFill: { backgroundColor: INK },
  cherryFill: { backgroundColor: GENERATE_CHERRY },
  busy: { opacity: 0.6 },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
