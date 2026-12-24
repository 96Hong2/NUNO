import {
  consentNeeded,
  freeLooksNow,
  LOOK_PRICE_GOLD,
  nextAfterRejection,
  SIGNUP_TRIAL_COUNT,
  stageButtonNote,
  type ManifestGarment,
  type PaymentKind,
} from "@nuno/generation";
import { layered, refKey, type Outfit } from "@nuno/outfit";
import { isSignedIn, signInNotice } from "@nuno/safety";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import {
  canDevSignIn,
  loadAccount,
  signInWithTestAccount,
  onAccountChange,
  type AccountState,
} from "../composition/account";
import {
  findRunningJob,
  findUnsavedJob,
  hasPersonPhoto,
  onGenerationFinished,
  submitGeneration,
} from "../composition/generation";
import { useAppToast } from "./app-toast";
import type { CatalogItem } from "./coordi-catalog";
import { GENERATE_CHERRY, JoinSheet, MakeLookSheet } from "./generate-sheets";
import { useGoldCharge } from "./gold-charge";
import { SERVER_UNREACHED } from "./load-failed";
import { Spinner } from "./spinner";
import { drawnOnStage } from "./stage-config";
import { FIXED_BOX_FONT_SCALE } from "./font-scale";
import { Text } from "./text";

const INK = "#151314";

/** 지금 무료로 접수할 수 있는 장 수. 오늘 무료 한도에 닿았으면 남은 장이 있어도 0 이다 */
const freeLooksOf = (state: AccountState): number =>
  state.gold ? freeLooksNow(state.gold.trialCount, state.gold.trialUsableToday) : 0;

const GOLD_UNREAD_MESSAGE = "골드를 불러오지 못했어요. 잠시 후 다시 시도해 주세요";

const PERSON_PHOTO_MESSAGE = "사람이 함께 찍힌 옷 사진은 완성 룩으로 만들 수 없어요";

type FlowSheet = "join" | "make" | null;

interface GenerateFlow {
  /**
   * 무대 바닥 도구 줄 오른쪽 「이대로 입히기」. 자리는 그리는 쪽이 정한다. 서버가 없거나 스위치가 꺼지면 null.
   * 스위치를 읽지 못했으면 같은 자리에 「서버 연결 확인」 을 그린다.
   */
  button: ReactNode;
  /** 화면 맨 위에 덮는 가입 시트와 「완성 룩 만들기」 시트 */
  sheets: ReactNode;
  /** 무대 단추가 보이는지. 서버가 없거나 스위치가 꺼졌거나 계정을 아직 읽지 않았으면 false */
  available: boolean;
  /** 만드는 중인 작업이나 저장하지 않은 결과가 있어 무대 단추가 그 작업을 여는 상태인지 */
  hasPendingJob: boolean;
  /**
   * 「코디 메뉴」 의 「이대로 입히기」: 무대 단추가 「이대로 입히기」 일 때만 그것을 누른 것과 같다.
   * 앞선 작업 화면은 열지 않는다. 부르는 쪽이 먼저 available 과 hasPendingJob 을 본다.
   */
  start: () => void;
}

/** 무대 단추가 가리키는 것: 만들기, 만드는 중인 작업, 다 됐는데 저장하지 않은 결과 */
type StageState =
  | { kind: "make"; note: string | null; empty: boolean }
  | { kind: "running"; jobId: string }
  | { kind: "done"; jobId: string };

/**
 * 피팅룸 「이대로 입히기」 흐름: 가입 시트 → 동의 화면 → 「완성 룩 만들기」 시트 → 접수.
 * 시트 한 틀이 무료, 골드, 골드 부족 세 상태를 그린다. 가입하면 처음 누른 흐름을 잇는다.
 * 동의 화면이 동의를 받으면 `make=1` 로 이 화면에 돌아와 시트를 연다.
 */
export function useGenerateFlow(
  twinKey: string,
  /** 무대 코디. 아직 읽지 않았으면 null */
  outfit: Outfit | null,
  catalog: ReadonlyMap<string, CatalogItem>,
): GenerateFlow {
  const router = useRouter();
  const toast = useAppToast();
  const params = useLocalSearchParams<{ make?: string }>();
  const [account, setAccount] = useState<AccountState | null>(null);
  const [sheet, setSheet] = useState<FlowSheet>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const charge = useGoldCharge();

  const [unsavedJob, setUnsavedJob] = useState<string | null>(null);
  const [runningJob, setRunningJob] = useState<string | null>(null);

  const reload = useCallback(() => loadAccount().then((next) => (setAccount(next), next)), []);
  const reloadJobs = useCallback(() => {
    void findUnsavedJob().then(setUnsavedJob, () => setUnsavedJob(null));
    void findRunningJob().then(setRunningJob, () => setRunningJob(null));
  }, []);
  useFocusEffect(
    useCallback(() => {
      void reload();
      reloadJobs();
    }, [reload, reloadJobs]),
  );
  useEffect(() => onAccountChange(() => void reload()), [reload]);
  // 앱을 다시 앞으로 가져오면 계정 값을 다시 읽는다. 그사이 서버에 닿게 됐으면 「이대로 입히기」 가 나온다.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void reload();
    });
    return () => subscription.remove();
  }, [reload]);
  // 무대에 머문 채로 작업이 끝나도 단추가 바로 바뀌게, 작업 감시가 끝난 작업을 적을 때 다시 읽는다.
  useEffect(() => onGenerationFinished(reloadJobs), [reloadJobs]);

  const notify = (message: string) => toast.show(message);

  // 무대에 그리는 옷은 자리와 겹침 순위(안쪽이 0)를 싣는다. 서버가 그 순위로 옷 그림을 붙이고 겹침 지시문을 만든다.
  // 그리지 않는 옷(착용 위치 없는 액세서리 등)이 하나라도 있으면 서버는 고정 지시문을 쓴다.
  // 순위는 무대 그림처럼 그리는 옷끼리만 0 부터 매긴다. 그리지 않는 옷의 자리가 바뀌어도 같은 순위다.
  // 「옷 조정」 으로 고른 착용 방식은 저장한 값만 싣는다. 서버는 착용 방식이 없는 아이웨어를 눈에 쓴다.
  const layerOf = new Map(
    layered(outfit ?? [])
      .filter((piece) => drawnOnStage(piece, catalog))
      .map((piece, index) => [refKey(piece.ref), index]),
  );
  const items: ManifestGarment[] = (outfit ?? []).flatMap((piece) => {
    const item = catalog.get(refKey(piece.ref));
    if (!item) return [];
    const drawn = drawnOnStage(piece, catalog);
    return [
      {
        id: refKey(piece.ref),
        name: item.name,
        category: piece.category,
        ...(drawn ? { slot: piece.slot, layer: layerOf.get(refKey(piece.ref)) } : {}),
        ...(drawn && piece.wear ? { wear: piece.wear } : {}),
        closet: item.sample ? null : "mine",
        imageHash: "",
      },
    ];
  });

  const proceed = (state: AccountState) => {
    // 스위치나 동의를 읽지 못했다. 꺼졌거나 동의하지 않은 것이 아니므로 연결 실패로 알린다.
    if (state.switchesUnread || (state.signedIn && state.consent === null)) {
      setSheet(null);
      notify(SERVER_UNREACHED);
      return;
    }
    // 띄워 둔 사이 「이대로 입히기」 스위치가 꺼졌다. 다시 읽은 계정 값으로 단추가 사라진다.
    if (!state.generateOn) {
      setSheet(null);
      const next = nextAfterRejection("switch_off");
      if (next.kind === "notice") notify(next.message);
      return;
    }
    if (!state.signedIn) {
      setSheet("join");
      return;
    }
    if (consentNeeded(state.consent)) {
      setSheet(null);
      router.push("/generate/consent");
      return;
    }
    if (state.gold === null) {
      setSheet(null);
      notify(GOLD_UNREAD_MESSAGE);
      return;
    }
    setSheet("make");
  };

  // 동의 화면이나 실패 화면 「같은 코디로 다시 만들기」 에서 돌아오면 「완성 룩 만들기」 시트를 연다.
  // 무대에 옷이 없으면 열지 않는다. 골드를 읽지 못했으면 시트 대신 알림을 띄운다.
  const ready = outfit !== null;
  const hasItems = items.length > 0;
  useEffect(() => {
    if (params.make !== "1" || !ready) return;
    router.setParams({ make: undefined });
    if (!hasItems) return;
    void reload().then((state) => {
      if (state.signedIn && state.consent === null) {
        toast.show(SERVER_UNREACHED);
        return;
      }
      if (!state.signedIn || consentNeeded(state.consent)) return;
      if (state.gold === null) toast.show(GOLD_UNREAD_MESSAGE);
      else setSheet("make");
    });
  }, [params.make, reload, router, ready, hasItems, toast]);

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

  const press = () => {
    if (!account) return;
    if (items.length === 0) {
      notify("옷을 한 벌 이상 입히면 만들 수 있어요");
      return;
    }
    void run(async () => {
      if (await hasPersonPhoto(items)) {
        notify(PERSON_PHOTO_MESSAGE);
        return;
      }
      proceed(await reload());
    });
  };

  const signIn = () =>
    void run(async () => {
      const outcome = await signInWithTestAccount();
      const notice = signInNotice(outcome);
      if (notice) notify(notice);
      if (!isSignedIn(outcome)) return;
      proceed(await reload());
    });

  const submit = (payWith: PaymentKind) =>
    void run(async () => {
      const outcome = await submitGeneration(
        twinKey,
        items,
        payWith,
        outfit ? { outfit, catalog } : undefined,
      );
      if (outcome.kind === "job") {
        setSheet(null);
        setRunningJob(outcome.jobId);
        void reload();
        router.push(`/generate/${outcome.jobId}`);
        return;
      }
      if (outcome.kind === "hadPerson") {
        notify(PERSON_PHOTO_MESSAGE);
        return;
      }
      const { next } = outcome;
      if (next.kind === "notice") {
        // 스위치가 꺼져 거절됐을 수 있다. 계정 값을 다시 읽어 꺼졌으면 단추를 숨긴다.
        notify(next.message);
        const state = await reload();
        if (!state.generateOn) setSheet(null);
        return;
      }
      const state = await reload();
      if (next.kind === "consent") {
        setSheet(null);
        router.push("/generate/consent");
      } else if (next.kind === "goldShort" || next.kind === "paymentChanged") {
        // 그사이 무료 장이나 골드가 바뀌었다. 다시 읽은 값으로 시트가 상태를 다시 고른다.
        setSheet("make");
      } else {
        proceed(state);
      }
    });

  // 골드 부족 상태의 「골드 충전」: 시트를 닫고 충전 시트를 연다. 충전이 끝나거나 닫으면
  // 계정 값을 다시 읽어 같은 「완성 룩 만들기」 시트를 연다. 골드가 들어왔으면 시트는 골드 상태다.
  const openCharge = () => {
    const balance = account?.gold?.balance ?? 0;
    setSheet(null);
    charge.open({
      need: LOOK_PRICE_GOLD - balance,
      onEnd: (end) => {
        if (end.kind === "signedOut") return;
        void reload().then((state) => {
          if (state.signedIn && state.gold) setSheet("make");
        });
      },
    });
  };

  // 「서버 연결 확인」: 계정 값을 다시 읽고, 여전히 스위치를 읽지 못하면 알림을 띄운다.
  const retry = () =>
    void run(async () => {
      const state = await reload();
      if (state.switchesUnread) notify(SERVER_UNREACHED);
    });

  const freeLooks = account ? freeLooksOf(account) : 0;
  const visible = Boolean(account?.server && account.generateOn);
  // 가입 전에는 가입하면 받을 무료 장 수, 가입 뒤 골드를 못 읽었으면 글자를 비운다.
  let note: string | null = stageButtonNote(SIGNUP_TRIAL_COUNT);
  if (account?.signedIn) note = account.gold ? stageButtonNote(freeLooks) : null;

  // 알림을 놓쳐도 저장하지 않은 결과로 돌아갈 수 있게, 다 된 결과가 있으면 단추 자체가 그 결과를 연다.
  let stage: StageState = { kind: "make", note, empty: items.length === 0 };
  if (account?.signedIn && unsavedJob) stage = { kind: "done", jobId: unsavedJob };
  else if (account?.signedIn && runningJob) stage = { kind: "running", jobId: runningJob };

  const openJob = (jobId: string) => router.push(`/generate/${jobId}`);
  let button: ReactNode = null;
  if (visible) {
    button = <StageGenerateButton state={stage} busy={busy} onMake={press} onOpen={openJob} />;
  } else if (account?.server && account.switchesUnread) {
    button = <ServerRetryButton busy={busy} onPress={retry} />;
  }

  const sheets = (
    <>
      <JoinSheet
        visible={sheet === "join"}
        devSignIn={canDevSignIn()}
        busy={busy}
        onDevSignIn={signIn}
        onClose={() => setSheet(null)}
      />
      <MakeLookSheet
        visible={sheet === "make"}
        freeLooks={freeLooks}
        trialCount={account?.gold?.trialCount ?? 0}
        balance={account?.gold?.balance ?? 0}
        busy={busy}
        onMake={submit}
        onCharge={account?.chargeOn ? openCharge : undefined}
        onClose={() => setSheet(null)}
      />
      {charge.sheets}
    </>
  );

  const start = () => {
    if (visible && stage.kind === "make") press();
  };

  return {
    button,
    sheets,
    available: visible,
    hasPendingJob: stage.kind !== "make",
    start,
  };
}

/** 무대 단추 한 자리. 만들기(체리), 만드는 중(흰 바탕과 원 진행 표시), 다 된 결과(잉크) 가운데 하나를 그린다 */
function StageGenerateButton({
  state,
  busy,
  onMake,
  onOpen,
}: {
  state: StageState;
  /** 누른 뒤 계정과 옷 사진을 확인하는 중. 다시 눌러도 받지 않으므로 확인 중임을 보인다 */
  busy: boolean;
  onMake: () => void;
  onOpen: (jobId: string) => void;
}) {
  const frame = [styles.base, styles.full];
  // 글자를 키운 아이폰에서는 한 줄에 두면 좁은 화면 밖으로 나가, 남은 장 글자를 단추 글자 아래에 둔다.
  const stacked = useWindowDimensions().fontScale > 1;

  if (state.kind === "done") {
    return (
      <Pressable
        role="button"
        aria-label="완성된 룩 보기"

        onPress={() => onOpen(state.jobId)}
        style={[...frame, styles.done]}
      >
        <Text style={styles.statusLabelLight}>완성된 룩 보기</Text>
      </Pressable>
    );
  }
  if (state.kind === "running") {
    return (
      <Pressable
        role="button"
        aria-label="완성 룩 만드는 중"

        onPress={() => onOpen(state.jobId)}
        style={[...frame, styles.running]}
      >
        <Spinner size="small" color={INK} />
        <Text style={styles.statusLabel}>완성 룩 만드는 중</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      role="button"
      aria-label="이대로 입히기"
      aria-disabled={state.empty}
      aria-busy={busy}
      onPress={onMake}
      style={({ pressed }) => [
        ...frame,
        styles.make,
        stacked && styles.stacked,
        state.empty && styles.dim,
        !state.empty && (pressed || busy) && styles.pressed,
      ]}
    >
      {/* 확인 중 표시는 남은 장 글자(없으면 단추 글자) 자리에 겹쳐 그려 단추 폭이 바뀌지 않게 한다. */}
      <View>
        <Text
          maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE}
          style={[styles.label, busy && state.note === null && styles.hidden]}
        >
          이대로 입히기
        </Text>
        {busy && state.note === null ? <BusyMark /> : null}
      </View>
      {state.note === null ? null : (
        <View>
          <Text
            maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE}
            style={[styles.note, busy && styles.hidden]}
          >
            {state.note}
          </Text>
          {busy ? <BusyMark /> : null}
        </View>
      )}
    </Pressable>
  );
}

/** 기능 스위치를 읽지 못했을 때 「이대로 입히기」 자리에 그리는 연결 안내 단추. 누르면 다시 읽는다 */
function ServerRetryButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="button"
      aria-label="서버 연결 확인"
      aria-busy={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        styles.full,
        styles.running,
        (pressed || busy) && styles.pressed,
      ]}
    >
      {busy ? <Spinner size="small" color={INK} /> : null}
      <View>
        <Text style={styles.statusLabel}>서버 연결 확인</Text>
        <Text style={styles.retryNote}>연결되면 입힐 수 있어요</Text>
      </View>
    </Pressable>
  );
}

/** 단추 글자 자리 가운데에 겹치는 흰 진행 표시 */
function BusyMark() {
  return (
    <View style={styles.busyMark}>
      <Spinner size="small" color="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  // 무대 바닥 도구 줄 오른쪽: 높이 48, 모서리 24, 좌우 안쪽 20
  full: { height: 48, paddingHorizontal: 20, borderRadius: 24 },
  make: { backgroundColor: GENERATE_CHERRY },
  stacked: { flexDirection: "column", gap: 0 },
  running: {
    borderWidth: 1,
    borderColor: "#E7E6E3",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  done: { backgroundColor: INK },
  dim: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  hidden: { opacity: 0 },
  busyMark: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { color: "#fff", fontSize: 16, lineHeight: 22, fontWeight: "600" },
  note: { color: "rgba(255,255,255,0.85)", fontSize: 13, lineHeight: 18, fontWeight: "500" },
  statusLabel: { color: INK, fontSize: 13, fontWeight: "600" },
  retryNote: { color: "#6B6866", fontSize: 11, lineHeight: 15, fontWeight: "500" },
  statusLabelLight: { color: "#fff", fontSize: 13, fontWeight: "600" },
});
