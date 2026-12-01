import { chargeContinueLabel } from "@nuno/generation";
import {
  closetFullTitle,
  closetSlotOfferView,
  closetSlotsAddedMessage,
  CLOSET_SLOT_PACK,
  CLOSET_SLOT_PRICE_GOLD,
} from "@nuno/wardrobe";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { isSignedIn, signInNotice } from "@nuno/safety";
import { canDevSignIn, loadAccount, signInWithTestAccount } from "../composition/account";
import {
  buyClosetSlots,
  checkClosetRoom,
  closetSlotLimitForLabel,
  newClosetSlotRequestId,
  onClosetSlotLimitChange,
  refreshClosetSlotLimit,
} from "../composition/wardrobe";
import { useAppToast } from "./app-toast";
import { GENERATE_CHERRY, JoinSheet } from "./generate-sheets";
import { useGoldCharge } from "./gold-charge";
import { OverlaySheet } from "./overlay-sheet";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

const LOAD_FAILED = "옷장 칸을 불러오지 못했어요. 잠시 후 다시 시도해 주세요";
const GOLD_UNREAD = "골드를 불러오지 못했어요. 잠시 후 다시 시도해 주세요";
const BUY_FAILED = "옷장 칸을 추가하지 못했어요. 잠시 후 다시 시도해 주세요";

// 웹 Modal 은 닫히는 움직임이 끝나야 빠진다. 옷 추가 시트와 같은 까닭으로 웹에서는 움직임 없이 닫는다.
const LAYER_ANIMATION = Platform.OS === "web" ? "none" : "fade";

/** 「내 옷장 N / M칸」 의 M. 서버 상한이 바뀌면(칸 추가, 로그인, 로그아웃) 다시 그린다 */
export function useClosetSlotLimit(): number {
  const [limit, setLimit] = useState(closetSlotLimitForLabel);
  useEffect(() => {
    const off = onClosetSlotLimitChange(() => setLimit(closetSlotLimitForLabel()));
    void refreshClosetSlotLimit().then(() => setLimit(closetSlotLimitForLabel()));
    return off;
  }, []);
  return limit;
}

type Step =
  | { kind: "full"; used: number; limit: number }
  | { kind: "join" }
  | { kind: "offer"; balance: number; chargeOn: boolean; notice?: string | null }
  | { kind: "charging" }
  | null;

interface Pending {
  adding: number;
  run: () => void | Promise<void>;
}

interface ClosetSlotGuard {
  /**
   * 옷장에 adding 벌을 추가할 자리가 있으면 run 을 부르고 true 다. 없으면 「옷장 N칸이 다 찼어요」 를 열고 false 다.
   * 칸을 추가해도 run 은 다시 부르지 않는다. 사용자가 추가하던 단추를 다시 누른다.
   */
  guard: (adding: number, run: () => void | Promise<void>) => Promise<boolean>;
  /** 화면 맨 위에 덮는 칸 시트 묶음. 옷 추가 시트(Modal) 위에도 보이게 Modal 한 겹에 담는다 */
  sheets: ReactNode;
}

/**
 * 옷장이 찼는지 보고, 찼으면 「옷장 N칸이 다 찼어요」 → (가입 전이면 가입 시트) → 「옷장 칸 추가」 로 잇는다.
 * onNotice 는 칸 시트 흐름이 알림으로 끝날 때(추가 성공, 실패) 알림을 띄우기 직전에 부른다.
 * 옷 추가 시트처럼 알림을 가리는 Modal 을 닫을 때 쓴다. 닫지 않으면 알림이 그 시트 뒤에 가려진다.
 */
export function useClosetSlotGuard(options: { onNotice?: () => void } = {}): ClosetSlotGuard {
  const toast = useAppToast();
  const [step, setStep] = useState<Step>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pending = useRef<Pending | null>(null);
  // 「4골드 사용」 의 요청 ID. 서버에 닿지 못했거나 5xx 면 시트를 닫았다 다시 열어도 같은 ID 를 보낸다.
  // 그래서 앞 요청이 실제로는 처리됐어도 골드를 두 번 쓰지 않는다. 답(성공, 부족, 다른 계정 ID)을 받으면 버린다.
  const requestId = useRef<string | null>(null);
  const { onNotice } = options;
  const charge = useGoldCharge();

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

  const close = useCallback(() => {
    pending.current = null;
    setStep(null);
  }, []);

  const fail = (message: string) => {
    close();
    onNotice?.();
    toast.show(message);
  };

  const guard = useCallback(async (adding: number, task: () => void | Promise<void>) => {
    const room = await checkClosetRoom(adding);
    if (room.hasRoom) {
      await task();
      return true;
    }
    pending.current = { adding, run: task };
    setStep({ kind: "full", used: room.used, limit: room.limit });
    return false;
  }, []);

  // 가입한 뒤: 상한을 다시 읽어 이미 칸이 남았으면 시트 없이 하던 옷 추가를 이어 간다.
  // notice(「계정 삭제를 취소했어요」)는 「옷장 칸 추가」 시트로 이어 가면 그 시트 안에 보인다.
  // 알림 띠로 띄우면 이 Modal 뒤에 가려진다. 시트 없이 끝나면 칸 시트를 닫은 뒤 알림으로 띄운다.
  const offerSignedIn = async (notice: string | null = null) => {
    const current = pending.current;
    if (!current) return;
    if ((await refreshClosetSlotLimit()) === null) {
      fail(LOAD_FAILED);
      return;
    }
    const room = await checkClosetRoom(current.adding);
    if (room.hasRoom) {
      close();
      await current.run();
      if (notice) toast.show(notice);
      return;
    }
    const account = await loadAccount();
    if (!account.gold) {
      fail(GOLD_UNREAD);
      return;
    }
    setStep({ kind: "offer", balance: account.gold.balance, chargeOn: account.chargeOn, notice });
  };

  const addSlots = () =>
    void run(async () => {
      const account = await loadAccount();
      if (!account.signedIn) {
        setStep({ kind: "join" });
        return;
      }
      await offerSignedIn();
    });

  const signIn = () =>
    void run(async () => {
      const outcome = await signInWithTestAccount();
      const notice = signInNotice(outcome);
      // 실패와 삭제된 계정은 칸 시트와 옷 추가 시트를 모두 닫고 알린다. 열어 두면 알림이 Modal 뒤에 가려진다.
      if (!isSignedIn(outcome)) {
        fail(notice ?? "");
        return;
      }
      await offerSignedIn(notice);
    });

  const buy = () =>
    void run(async () => {
      requestId.current ??= newClosetSlotRequestId();
      const result = await buyClosetSlots(requestId.current);
      if (result.kind !== "unreachable" && result.kind !== "signedOut") requestId.current = null;
      if (result.kind === "bought") {
        close();
        onNotice?.();
        toast.show(closetSlotsAddedMessage(result.used, result.limit));
        return;
      }
      if (result.kind === "short") {
        // 그사이 골드가 줄었으면 다시 읽은 잔액으로 부족한 골드 표를 보인다.
        // 잔액이 가격 이상인데도 거절됐으면(환불로 유상 잔액이 음수) 같은 시트를 다시 열지 않고 알린다.
        const account = await loadAccount();
        if (!account.gold) fail(GOLD_UNREAD);
        else if (closetSlotOfferView(account.gold.balance).kind === "buy") fail(BUY_FAILED);
        else setStep({ kind: "offer", balance: account.gold.balance, chargeOn: account.chargeOn });
        return;
      }
      if (result.kind === "signedOut") {
        setStep({ kind: "join" });
        return;
      }
      fail(BUY_FAILED);
    });

  // 「N골드 충전하고 계속하기」: 충전이 끝나면 칸 추가를 이어 간다. 결제 없이 닫으면 「옷장 칸 추가」 로 돌아온다.
  // 취소, 늦어짐, 실패는 칸 시트를 닫고 충전 알림을 보인다(이 Modal 이 열려 있으면 알림이 가려진다).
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
          void loadAccount().then((account) => {
            if (account.gold) {
              setStep({ kind: "offer", balance: account.gold.balance, chargeOn: account.chargeOn });
            } else fail(GOLD_UNREAD);
          });
          return;
        }
        close();
        onNotice?.();
      },
    });
  };

  const sheets = (
    <Modal
      visible={step !== null}
      transparent
      animationType={LAYER_ANIMATION}
      onRequestClose={close}
    >
      <View style={styles.layer}>
        {step?.kind === "full" ? (
          <ClosetFullSheet
            used={step.used}
            limit={step.limit}
            busy={busy}
            onAdd={addSlots}
            onClose={close}
          />
        ) : null}
        <JoinSheet
          visible={step?.kind === "join"}
          title="골드를 쓰려면 가입해요"
          body="가입은 무료예요. 닫아도 옷장은 이 휴대폰에 그대로 남아요"
          devSignIn={canDevSignIn()}
          busy={busy}
          onDevSignIn={signIn}
          onClose={close}
        />
        {step?.kind === "offer" ? (
          <ClosetSlotOfferSheet
            balance={step.balance}
            notice={step.notice ?? null}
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

  return { guard, sheets };
}

/** 「옷장 N칸이 다 찼어요」. 옷은 들어가지 않았다 */
function ClosetFullSheet({
  used,
  limit,
  busy,
  onAdd,
  onClose,
}: {
  used: number;
  limit: number;
  busy: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  return (
    <OverlaySheet visible title={closetFullTitle(limit)} hideClose onClose={onClose}>
      <Text style={styles.body}>
        {`옷장 칸을 추가하면 옷을 더 추가할 수 있어요. ${CLOSET_SLOT_PRICE_GOLD}골드로 ${CLOSET_SLOT_PACK}칸을 추가해요`}
      </Text>
      <Text style={styles.count}>{`내 옷장 ${used} / ${limit}칸`}</Text>
      <Pressable
        role="button"
        disabled={busy}
        onPress={onAdd}
        style={[styles.primary, styles.inkFill, busy && styles.busy]}
      >
        <Text style={styles.primaryLabel}>옷장 칸 추가</Text>
      </Pressable>
      <Pressable role="button" onPress={onClose} style={[styles.primary, styles.secondary]}>
        <Text style={styles.secondaryLabel}>닫기</Text>
      </Pressable>
    </OverlaySheet>
  );
}

/**
 * 「옷장 칸 추가」. 골드가 모자라면 「필요한 골드」, 「내 골드」, 「부족한 골드」 표와 「N골드 충전하고 계속하기」 다.
 * onCharge 가 없으면(충전 스위치 꺼짐) 표만 보인다.
 */
function ClosetSlotOfferSheet({
  balance,
  notice,
  busy,
  onBuy,
  onCharge,
  onClose,
}: {
  balance: number;
  /** 가입하면서 생긴 알림(「계정 삭제를 취소했어요」). 시트 맨 위에 한 줄로 보인다 */
  notice: string | null;
  busy: boolean;
  onBuy: () => void;
  onCharge?: (need: number) => void;
  onClose: () => void;
}) {
  const view = closetSlotOfferView(balance);
  return (
    <OverlaySheet visible title="옷장 칸 추가" onClose={onClose}>
      {notice ? (
        <Text role="status" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <Text style={styles.body}>{`옷장 칸을 ${CLOSET_SLOT_PACK}칸 추가해요`}</Text>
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
          onPress={() => onCharge(CLOSET_SLOT_PRICE_GOLD - balance)}
          style={[styles.primary, styles.inkFill, busy && styles.busy]}
        >
          <Text style={styles.primaryLabel}>
            {chargeContinueLabel(CLOSET_SLOT_PRICE_GOLD - balance)}
          </Text>
        </Pressable>
      ) : null}
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1 },
  body: { fontSize: 15, lineHeight: 22, color: SUB },
  count: { fontSize: 14, fontWeight: "600", color: INK },
  notice: {
    fontSize: 14,
    fontWeight: "600",
    color: INK,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: "#F4F3F1",
  },
  table: { gap: 6 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowLabel: { fontSize: 14, color: SUB },
  rowValue: { fontSize: 14, fontWeight: "600", color: INK },
  rowValueStrong: { fontSize: 16, fontWeight: "700" },
  primary: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  inkFill: { backgroundColor: INK },
  cherryFill: { backgroundColor: GENERATE_CHERRY },
  secondary: { borderWidth: 1, borderColor: LINE, backgroundColor: "#fff" },
  busy: { opacity: 0.6 },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  secondaryLabel: { color: INK, fontSize: 16, fontWeight: "600" },
});
