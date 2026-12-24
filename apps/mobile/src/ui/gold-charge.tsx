import {
  CHARGE_CANCELLED,
  CHARGE_CHECKING,
  CHARGE_DELAYED,
  CHARGE_NOT_PAID,
  CHARGE_SHEET_TITLE,
  CHARGE_START_FAILED,
  CHARGE_SWITCH_OFF,
  chargedMessage,
  chargePayLabel,
  defaultChargePack,
  GOLD_PACKS,
  goldPackWon,
  REFUND_REQUEST_URL,
  RESTORE_FAILED,
  restoreMessage,
  WITHDRAWAL_NOTICE,
  type GoldPack,
} from "@nuno/generation";
import { isSignedIn, signInNotice } from "@nuno/safety";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { canDevSignIn, loadAccount, signInWithTestAccount } from "../composition/account";
import { chargeGold, restorePurchases, type ChargeOutcome } from "../composition/purchase";
import { useAppToast } from "./app-toast";
import { JoinSheet } from "./generate-sheets";
import { OverlaySheet } from "./overlay-sheet";
import { Spinner } from "./spinner";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

/** 충전 흐름이 끝난 뒤 부르는 쪽이 받는 결과. closed 는 결제 없이 시트를 닫은 것이다 */
export type ChargeEnd = ChargeOutcome | { kind: "closed" };

interface ChargeRequest {
  /** 모자란 골드. 그 골드를 채우는 가장 작은 칸을 먼저 고른다 */
  need?: number;
  /**
   * 흐름이 끝나면 알림을 띄우기 직전에 부른다. 충전 뒤 원래 시트로 돌아가거나 하던 일을 이을 때 쓴다.
   * false 를 돌려주면 이 흐름의 알림을 띄우지 않는다(부르는 쪽이 이어서 다른 알림을 띄울 때).
   */
  onEnd?: (end: ChargeEnd) => boolean | void;
}

type Step =
  | { kind: "join" }
  | { kind: "pick"; pack: GoldPack }
  | { kind: "test"; pack: GoldPack }
  | { kind: "checking"; pack: GoldPack }
  | null;

interface GoldCharge {
  /** 충전 시트를 연다. 가입 전이면 「결제하려면 가입해요」 를 거친다 */
  open: (request?: ChargeRequest) => void;
  /** 충전 시트, 「시험 결제」 시트, 가입 시트 */
  sheets: ReactNode;
  /** 충전 시트 묶음이 하나라도 열려 있다 */
  active: boolean;
}

/** 「구매 내역 복원」 을 부르고 결과 알림을 띄운다. 누르는 중에 다시 눌러도 한 번만 부른다 */
export function useRestorePurchases(): { restore: () => void; busy: boolean } {
  const toast = useAppToast();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const restore = useCallback(() => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    void restorePurchases()
      .catch(() => ({ kind: "failed" }) as const)
      .then((outcome) => {
        toast.show(
          outcome.kind === "restored"
            ? restoreMessage(outcome.granted, outcome.balance)
            : RESTORE_FAILED,
        );
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  }, [toast]);
  return { restore, busy };
}

/**
 * 충전 흐름: (가입 전이면 가입 시트) → 「얼마나 충전할까요?」 → 결제 창 → 「결제를 확인하고 있어요」 → 알림.
 * 웹 개발 빌드의 결제 창은 「시험 결제」 시트다.
 */
export function useGoldCharge(): GoldCharge {
  const toast = useAppToast();
  const { restore } = useRestorePurchases();
  const [step, setStep] = useState<Step>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const request = useRef<ChargeRequest>({});
  const answerTest = useRef<((pay: boolean) => void) | null>(null);

  const end = (result: ChargeEnd, message: string | null, withRestore = false) => {
    setStep(null);
    const show = request.current.onEnd?.(result) !== false;
    request.current = {};
    if (!show || message === null) return;
    toast.show(
      message,
      withRestore ? [{ label: "구매 내역 복원", onPress: restore }] : undefined,
    );
  };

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

  const open = (next: ChargeRequest = {}) =>
    void run(async () => {
      request.current = next;
      const account = await loadAccount();
      setStep(
        account.signedIn ? { kind: "pick", pack: defaultChargePack(next.need) } : { kind: "join" },
      );
    });

  const signIn = () =>
    void run(async () => {
      const outcome = await signInWithTestAccount();
      const notice = signInNotice(outcome);
      // 삭제된 계정이면 알림만 띄우고 가입 시트를 열어 둔다. 그 밖의 실패만 시트를 닫는다.
      if (outcome === "failed") {
        end({ kind: "closed" }, notice ?? "로그인하지 못했어요. 잠시 후 다시 시도해 주세요");
        return;
      }
      if (notice) toast.show(notice);
      if (!isSignedIn(outcome)) return;
      setStep({ kind: "pick", pack: defaultChargePack(request.current.need) });
    });

  const pay = (pack: GoldPack) =>
    void run(async () => {
      let outcome: ChargeOutcome;
      try {
        outcome = await chargeGold(pack, {
          promptTestPayment: () =>
            new Promise<boolean>((resolve) => {
              answerTest.current = resolve;
              setStep({ kind: "test", pack });
            }),
          onChecking: () => setStep({ kind: "checking", pack }),
        });
      } catch {
        outcome = { kind: "failed" };
      }
      switch (outcome.kind) {
        case "charged":
          end(outcome, chargedMessage(outcome.pack, outcome.balance));
          return;
        case "cancelled":
          end(outcome, CHARGE_CANCELLED);
          return;
        case "delayed":
          end(outcome, CHARGE_DELAYED, true);
          return;
        case "switchOff":
          end(outcome, CHARGE_SWITCH_OFF);
          return;
        case "signedOut":
          setStep({ kind: "join" });
          return;
        case "startFailed":
          end(outcome, CHARGE_START_FAILED);
          return;
        default:
          end(outcome, RESTORE_FAILED);
      }
    });

  const answer = (payNow: boolean) => {
    const resolve = answerTest.current;
    answerTest.current = null;
    resolve?.(payNow);
  };

  // 결제 시도 기록, 결제 창, 대조, 시험 로그인이 진행 중이면 닫지 않는다.
  // 닫힌 뒤 돌아온 결과가 「시험 결제」 나 충전 시트를 다시 열어 돌아갈 자리를 잃지 않게 한다.
  // 충전 시트를 결제 없이 닫으면 알리고, 가입 시트를 닫을 때는 알리지 않는다.
  const close = () => {
    if (busyRef.current) return;
    end({ kind: "closed" }, step?.kind === "pick" ? CHARGE_NOT_PAID : null);
  };

  const sheets = (
    <>
      <JoinSheet
        visible={step?.kind === "join"}
        title="결제하려면 가입해요"
        body="가입은 무료예요. 닫아도 옷장은 이 휴대폰에 그대로 남아요"
        devSignIn={canDevSignIn()}
        busy={busy}
        onDevSignIn={signIn}
        onClose={close}
      />
      {step?.kind === "pick" || step?.kind === "checking" ? (
        <ChargeSheet
          pack={step.pack}
          checking={step.kind === "checking"}
          busy={busy}
          onPick={(pack) => setStep({ kind: "pick", pack })}
          onPay={() => pay(step.pack)}
          onClose={close}
        />
      ) : null}
      {step?.kind === "test" ? (
        <TestPaymentSheet
          pack={step.pack}
          onPay={() => answer(true)}
          onCancel={() => answer(false)}
        />
      ) : null}
    </>
  );

  return { open, sheets, active: step !== null };
}

/** 「얼마나 충전할까요?」: 충전 칸 셋, 결제 금액 버튼, 청약철회 안내, 「환불 요청 방법」 */
function ChargeSheet({
  pack,
  checking,
  busy,
  onPick,
  onPay,
  onClose,
}: {
  pack: GoldPack;
  checking: boolean;
  busy: boolean;
  onPick: (pack: GoldPack) => void;
  onPay: () => void;
  onClose: () => void;
}) {
  return (
    <OverlaySheet visible title={CHARGE_SHEET_TITLE} hideClose onClose={onClose}>
      <Text style={styles.body}>1골드는 100원이에요. 결제한 금액만큼 골드가 충전돼요</Text>
      <View role="radiogroup" aria-label="충전할 골드">
        {GOLD_PACKS.map((option) => {
          const picked = option === pack;
          return (
            <Pressable
              key={option}
              role="radio"
              aria-checked={picked}
              aria-label={`${option}골드 ${goldPackWon(option)}`}
              disabled={checking || busy}
              onPress={() => onPick(option)}
              style={styles.option}
            >
              <View style={[styles.radio, picked && styles.radioOn]} />
              <Text style={[styles.optionLabel, picked && styles.optionLabelOn]}>
                {`${option}골드`}
              </Text>
              <Text style={styles.optionWon}>{goldPackWon(option)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.note}>{WITHDRAWAL_NOTICE}</Text>
      <Pressable
        role="link"
        onPress={() => void Linking.openURL(REFUND_REQUEST_URL).catch(() => undefined)}
        style={styles.linkRow}
      >
        <Text style={styles.linkLabel}>환불 요청 방법</Text>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
      {checking ? (
        <View style={styles.checking}>
          <Spinner color={INK} />
          <Text style={styles.checkingLabel}>{CHARGE_CHECKING}</Text>
        </View>
      ) : (
        <>
          <Pressable
            role="button"
            disabled={busy}
            onPress={onPay}
            style={[styles.primary, styles.inkFill, busy && styles.busy]}
          >
            <Text style={styles.primaryLabel}>{chargePayLabel(pack)}</Text>
          </Pressable>
          <Pressable role="button" disabled={busy} onPress={onClose} style={styles.textButton}>
            <Text style={styles.textButtonLabel}>닫기</Text>
          </Pressable>
        </>
      )}
    </OverlaySheet>
  );
}

/** 웹 개발 빌드의 결제 창 「시험 결제」. 실제 돈은 나가지 않고 가짜 구매 한 건을 쓴다 */
function TestPaymentSheet({
  pack,
  onPay,
  onCancel,
}: {
  pack: GoldPack;
  onPay: () => void;
  onCancel: () => void;
}) {
  return (
    <OverlaySheet visible title="시험 결제" hideClose onClose={onCancel}>
      <View style={styles.payRow}>
        <Text style={styles.payLabel}>{`${pack}골드`}</Text>
        <Text style={styles.payValue}>{goldPackWon(pack)}</Text>
      </View>
      <Pressable role="button" onPress={onPay} style={[styles.primary, styles.inkFill]}>
        <Text style={styles.primaryLabel}>결제하기</Text>
      </Pressable>
      <Pressable role="button" onPress={onCancel} style={[styles.primary, styles.secondary]}>
        <Text style={styles.secondaryLabel}>취소</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 13, lineHeight: 20, color: SUB, marginTop: -6 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: INK },
  radioOn: { borderWidth: 7 },
  optionLabel: { flex: 1, fontSize: 15, fontWeight: "500", color: INK },
  optionLabelOn: { fontWeight: "700" },
  optionWon: { fontSize: 15, fontWeight: "600", color: INK },
  note: { fontSize: 13, lineHeight: 20, color: SUB },
  linkRow: { flexDirection: "row", alignItems: "center", minHeight: 40, marginTop: -8 },
  linkLabel: { flex: 1, fontSize: 14, color: SUB },
  chevron: { fontSize: 20, color: "#B5B2AC" },
  checking: { minHeight: 100, alignItems: "center", justifyContent: "center", gap: 10 },
  checkingLabel: { fontSize: 15, fontWeight: "700", color: INK },
  payRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 14,
    borderRadius: 14,
    backgroundColor: "#F4F3F1",
  },
  payLabel: { fontSize: 15, color: INK },
  payValue: { fontSize: 15, fontWeight: "700", color: INK },
  primary: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  inkFill: { backgroundColor: INK },
  secondary: { borderWidth: 1, borderColor: LINE, backgroundColor: "#fff" },
  busy: { opacity: 0.6 },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  secondaryLabel: { color: INK, fontSize: 16, fontWeight: "600" },
  textButton: { alignItems: "center", justifyContent: "center", height: 44, marginTop: -8 },
  textButtonLabel: { fontSize: 14, fontWeight: "600", color: SUB },
});
