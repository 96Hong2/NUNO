import {
  AI_IMAGE_NOTE,
  closetLabel,
  generatedByNote,
  isFinishedStatus,
  lookFailureCopy,
  makingCopy,
  RESULT_FEEDBACK_BUTTON,
  RESULT_FEEDBACK_FAILED,
  RESULT_FEEDBACK_SENT,
  type ResultFeedbackChoice,
} from "@nuno/generation";
import {
  readWearStyle,
  sameOutfit,
  samplePiece,
  slotOf,
  type OutfitCategory,
  type OutfitPiece,
  type SampleGarmentKey,
} from "@nuno/outfit";
import { CHALLENGE_POST_ACTION } from "@nuno/feed";
import { isPresetTwinKey, type PresetTwinKey, type TwinParams } from "@nuno/twin";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  dropSettledJob,
  keepJob,
  leaveJob,
  loadJob,
  loadJobItems,
  markJobSeen,
  sendResultFeedback,
  submittedStageOf,
  type JobView,
  type WornGarment,
} from "../../src/composition/generation";
import { joinedChallenge } from "../../src/composition/challenge";
import { canChooseTestProvider } from "../../src/composition/test-provider";
import { changeOutfit, loadCoordi } from "../../src/composition/outfit";
import { loadCurrentTwin, loadTwinParams, switchTwin } from "../../src/composition/twin";
import { loadClosetImages } from "../../src/composition/wardrobe";
import { useAppToast } from "../../src/ui/app-toast";
import { buildCatalog, type CatalogItem } from "../../src/ui/coordi-catalog";
import { CoordiStage, STAGE_PINK } from "../../src/ui/coordi-stage";
import { LeaveResultSheet } from "../../src/ui/generate-sheets";
import { BackIcon, CloseIcon } from "../../src/ui/line-icon";
import { LoadFailed, LoadingMark } from "../../src/ui/load-failed";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { ResultFeedbackSheet } from "../../src/ui/result-feedback-sheet";
import { ShareLinkButton } from "../../src/ui/share-link-button";
import { ServerPhoto } from "../../src/ui/server-photo";
import { Text } from "../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const SURFACE = "#F6F5F3";
const PHOTO = "#EFEDEA";
const PAPER = "#FCFBFA";
/** 작업 상태를 묻는 간격 */
const POLL_MS = 2000;
/** 결과 화면 알림은 사진 아래쪽에 겹쳐 띄워 입은 옷 목록을 가리지 않는다(390×844 기준) */
const TOAST_OVER_PHOTO = 336;

/**
 * 입력 목록의 옷 키(`g:<ID>`, `s:<견본 키>`)로 무대 옷을 다시 만든다. 옷장 옷의 자리(착용 위치)는
 * 입력 목록에 없어 지금 옷장에서 읽은 옷 목록에서 가져온다. 옷장에서 지운 옷은 옷 목록에 없어 무대에 그리지 않는다.
 */
function pieceOf(item: WornGarment, catalog: ReadonlyMap<string, CatalogItem>): OutfitPiece | null {
  const piece = plainPieceOf(item, catalog);
  if (!piece) return null;
  // 입력 목록에 실은 착용 방식으로 무대의 아이웨어 자리를 잡는다.
  const wear = readWearStyle(piece.slot, item.wear);
  return wear ? { ...piece, wear } : piece;
}

function plainPieceOf(
  item: WornGarment,
  catalog: ReadonlyMap<string, CatalogItem>,
): OutfitPiece | null {
  if (item.id.startsWith("s:")) return samplePiece(item.id.slice(2) as SampleGarmentKey);
  if (item.id.startsWith("g:")) {
    const category = item.category as OutfitCategory;
    const slot = catalog.get(item.id)?.slot ?? slotOf(category);
    return { ref: { kind: "garment", id: item.id.slice(2) }, category, slot };
  }
  return null;
}

/** 저장 단추 상태. 실패하면 「다시 저장」 으로 다시 누르게 한다. 저장했는지는 저장한 룩 ID 로 안다 */
type SaveState = "idle" | "failed";

// 완성 룩 작업 한 화면: 만드는 중, 결과, 실패를 작업 상태(2초마다 물음)로 바꿔 보인다.
// 「무료로 만들기」, 「4골드 사용」, 무대 「완성 룩 만드는 중」, 작업 감시 알림 「보기」 가 모두 이 주소로 연다.
export default function GenerateJobScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const [job, setJob] = useState<JobView | null>(null);
  const [missing, setMissing] = useState(false);
  /** 한 번도 읽지 못한 채 서버에 닿지 않았다. 묻기는 이어 가고, 읽으면 풀린다 */
  const [unread, setUnread] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** 기기 요청 줄의 입은 옷과 트윈. 저장했거나 로그아웃한 뒤에는 줄이 없어 서버가 준 것을 쓴다 */
  const [ownItems, setOwnItems] = useState<WornGarment[]>([]);
  const [ownTwinKey, setOwnTwinKey] = useState<string | null>(null);
  const [twinParams, setTwinParams] = useState<TwinParams | undefined>(undefined);
  const [catalog, setCatalog] = useState<ReadonlyMap<string, CatalogItem>>(new Map());
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [keptLookId, setKeptLookId] = useState<string | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackReason, setFeedbackReason] = useState<ResultFeedbackChoice | null>(null);
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSending, setFeedbackSending] = useState(false);
  const pendingLeave = useRef<(() => void) | null>(null);
  /** 저장한 룩 ID. 없을 때 「공유하기」 를 누르면 먼저 저장한다 */
  const savedLookId = keptLookId ?? job?.savedLookId ?? null;
  const saved = savedLookId !== null;
  const items = useMemo(
    () => (ownItems.length > 0 ? ownItems : (job?.wornItems ?? [])),
    [ownItems, job?.wornItems],
  );
  const twinKey = ownTwinKey ?? job?.twinPreset ?? null;

  // 만드는 중 그림도 꾸민 트윈으로 그린다. 이 실행에서 접수했으면 접수 때 꾸밈 값을 쓰고,
  // 아니면 지금 꾸밈 값을 쓴다. 기본 사진으로 그리면 결과와 다른 트윈처럼 보인다.
  useEffect(() => {
    const submittedParams = submittedStageOf(jobId)?.params;
    if (submittedParams) setTwinParams(submittedParams);
    else if (isPresetTwinKey(twinKey))
      void loadTwinParams(twinKey).then(setTwinParams, () => undefined);
  }, [jobId, twinKey]);

  useEffect(() => {
    void loadJobItems(jobId).then((loaded) => {
      setOwnItems(loaded.items);
      setOwnTwinKey(loaded.twinKey);
    });
    void loadClosetImages("mine").then((garments) =>
      setCatalog(new Map(buildCatalog(garments).map((item) => [item.key, item]))),
    );
  }, [jobId]);

  // 끝날 때까지 묻는다. 끝나면 결과 서명 주소를 그대로 쓰고 더 묻지 않는다.
  const finished = job ? isFinishedStatus(job.status) : false;
  useEffect(() => {
    if (finished || missing) return;
    let alive = true;
    const tick = async () => {
      const loaded = await loadJob(jobId);
      if (!alive) return;
      if (loaded.kind === "ok") setJob(loaded.job);
      else if (loaded.kind === "missing") setMissing(true);
      else setUnread(true);
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [jobId, finished, missing, attempt]);

  useEffect(() => {
    if (finished) void markJobSeen(jobId);
  }, [finished, jobId]);

  // 서버가 작업을 찾지 못했거나, 결과 주소가 사라졌거나, 이미 저장한 결과면 기기 요청 줄을 지운다.
  // 남겨 두면 무대 단추가 늘 「완성된 룩 보기」 로 이 화면만 열어 새 완성 룩을 만들 수 없다.
  const settled =
    missing || Boolean(job?.savedLookId) || (job?.status === "succeeded" && job.result === null);
  useEffect(() => {
    if (settled) void dropSettledJob(jobId);
  }, [settled, jobId]);

  const unsaved = !missing && job?.status === "succeeded" && job.result !== null && !saved;
  usePreventRemove(unsaved, ({ repeat }) => {
    pendingLeave.current = repeat;
    setLeaveOpen(true);
  });

  const pieces = useMemo(
    () =>
      items
        .map((item) => pieceOf(item, catalog))
        .filter((piece): piece is OutfitPiece => piece !== null),
    [items, catalog],
  );

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/coordi"));
  const toStage = (make = false) => {
    if (router.canDismiss()) router.dismissAll();
    if (make) router.navigate({ pathname: "/fitting/coordi", params: { make: "1" } });
    else router.navigate("/fitting/coordi");
  };
  // 「같은 코디로 다시 만들기」: 그 트윈과 코디를 무대에 다시 입히고 「완성 룩 만들기」 시트를 연다.
  // 입은 옷을 읽지 못했거나, 이 기기 옷장에 없는 옷이 있거나, 무대가 그 코디와 다르면 시트를 열지 않고
  // 무대만 연다(다른 코디로 골드를 쓰지 않게). 옷장에 없는 옷은 접수할 때 입력 목록에서 빠진다.
  const retry = async () => {
    const inCloset = items.every((item) => !item.id.startsWith("g:") || catalog.has(item.id));
    if (pieces.length === 0 || !inCloset || !twinKey || !isPresetTwinKey(twinKey)) {
      toStage();
      return;
    }
    if ((await loadCurrentTwin()) !== twinKey) await switchTwin(twinKey);
    // 무대가 이미 같은 옷이면 그대로 둬 「옷 조정」 값을 지킨다.
    await changeOutfit((current) => (sameOutfit(current, pieces) ? current : pieces), { twinKey });
    const stage = await loadCoordi();
    toStage(stage.twinKey === twinKey && sameOutfit(stage.outfit, pieces));
  };

  // 저장한 룩 ID 를 돌려준다. 「공유하기」(share)와 「나가기」 확인(leave)도 저장하지 않은 룩을 이것으로 먼저 저장한다.
  // 챌린지에 참여한 동안 「룩북에 저장」(button)으로 저장하면 알림 단추가 「챌린지에 올리기」 다.
  const save = async (from: "button" | "share" | "leave"): Promise<string | null> => {
    if (busy) return null;
    setBusy(true);
    const lookId = await keepJob(jobId, items);
    setBusy(false);
    if (!lookId) {
      setSaveState("failed");
      toast.show("룩북에 저장하지 못했어요", undefined, { bottom: TOAST_OVER_PHOTO });
      return null;
    }
    setSaveState("idle");
    setKeptLookId(lookId);
    setLeaveOpen(false);
    const challenge = from === "button" ? await joinedChallenge() : null;
    toast.show(
      "모든 룩에 저장했어요",
      [
        challenge
          ? {
              label: CHALLENGE_POST_ACTION,
              onPress: () => router.push({ pathname: "/post/new", params: { look: lookId } }),
            }
          : {
              label: "룩북에서 보기",
              onPress: () =>
                router.push({ pathname: "/lookbook/[id]", params: { id: "all", look: lookId } }),
            },
      ],
      { bottom: TOAST_OVER_PHOTO },
    );
    if (from === "leave") pendingLeave.current?.();
    return lookId;
  };

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await leaveJob(jobId);
    } catch {
      // 표시를 적지 못해도 나간다. 무대에 「완성된 룩 보기」 가 남을 뿐 결과는 그대로다.
    }
    setBusy(false);
    setLeaveOpen(false);
    pendingLeave.current?.();
  };

  const openFeedback = () => {
    setFeedbackReason(null);
    setFeedbackNote("");
    setFeedbackOpen(true);
  };

  // 「보내기」: 보냈으면 시트를 닫고 알린다. 보내지 못하면 시트를 둔 채 알린다.
  // 결과가 그사이 숨겨졌거나 지워졌으면 다시 보내도 같으므로 시트를 닫고 찾지 못한 화면으로 바꾼다.
  // 숨긴 결과는 작업까지 없는 것이 되고, 지운 결과는 작업은 남되 결과 주소가 없다. 둘 다 더 볼 수 없는 결과다.
  const sendFeedback = async () => {
    if (feedbackSending || !feedbackReason || !job?.resultId) return;
    setFeedbackSending(true);
    const outcome = await sendResultFeedback(job.resultId, feedbackReason, feedbackNote);
    setFeedbackSending(false);
    if (outcome === "not_found") {
      setFeedbackOpen(false);
      const loaded = await loadJob(jobId);
      if (loaded.kind === "missing" || (loaded.kind === "ok" && loaded.job.result === null)) {
        setMissing(true);
        return;
      }
    }
    if (outcome === "sent") setFeedbackOpen(false);
    toast.show(outcome === "sent" ? RESULT_FEEDBACK_SENT : RESULT_FEEDBACK_FAILED, undefined, {
      bottom: TOAST_OVER_PHOTO,
    });
  };

  // 시험 빌드는 접수 때 올린 무대 그림을 그대로 보인다. 결과도 같은 그림이라 바뀌지 않는다.
  const submittedPreview = submittedStageOf(jobId)?.previewUri ?? null;
  const preview = submittedPreview ? (
    <Image
      role="img"
      aria-label="접수한 무대 그림"
      source={{ uri: submittedPreview }}
      resizeMode="contain"
      style={styles.fill}
    />
  ) : twinKey ? (
    <CoordiStage
      thumbnail
      twinKey={twinKey as PresetTwinKey}
      outfit={pieces}
      catalog={catalog}
      twinParams={twinParams}
    />
  ) : null;

  if (missing) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.muted}>이 완성 룩을 찾지 못했어요</Text>
        <Pressable role="button" onPress={() => toStage()}>
          <Text style={styles.link}>코디로 돌아가기</Text>
        </Pressable>
      </View>
    );
  }
  if (!job) {
    return (
      <View style={styles.screen}>
        <Header left={<BackButton onPress={back} />} />
        {unread ? (
          <LoadFailed
            message="완성 룩을 불러오지 못했어요"
            onRetry={() => {
              setUnread(false);
              setAttempt((now) => now + 1);
            }}
          />
        ) : (
          <LoadingMark label="완성 룩을 불러오는 중" />
        )}
      </View>
    );
  }
  // 시험 빌드에서만 어느 공급사로 만들었는지 사진 아래에 작게 적는다.
  const providerNote = canChooseTestProvider()
    ? generatedByNote(job.provider ?? null, job.providerLabel ?? null)
    : null;

  if (!finished) {
    const copy = makingCopy(job.status);
    return (
      <View style={styles.screen}>
        <Header
          left={
            <Pressable
              role="button"
              aria-label="닫기"
              onPress={() => toStage()}
              style={styles.closeButton}
            >
              <CloseIcon color={INK} />
              <Text style={styles.closeLabel}>닫기</Text>
            </Pressable>
          }
        />
        <View style={styles.makingBody}>
          <View style={styles.makingPhoto}>{preview}</View>
          <View
            role="progressbar"
            aria-label="만드는 중"
            aria-valuenow={copy.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            style={styles.track}
          >
            <View style={[styles.fillBar, { width: `${copy.percent}%` }]} />
          </View>
          <Text style={styles.makingTitle}>{copy.title}</Text>
          <Text style={styles.makingNote}>{copy.note}</Text>
        </View>
        <OverlayFooter style={styles.footer}>
          <Pressable
            role="button"
            onPress={() => toStage()}
            style={[styles.button, styles.surfaceFill]}
          >
            <Text style={styles.surfaceLabel}>코디로 돌아가기</Text>
          </Pressable>
        </OverlayFooter>
      </View>
    );
  }

  if (job.status === "failed") {
    const copy = lookFailureCopy(job.paymentKind, job.failureCode, job.refund?.amount ?? 0);
    return (
      <View style={styles.screen}>
        <Header left={<BackButton onPress={back} />} />
        <ScrollView contentContainerStyle={styles.failBody}>
          <View style={styles.failPreviewFrame}>
            <View style={styles.failPreview}>{preview}</View>
            <View style={styles.failMark}>
              <Text style={styles.failMarkLabel}>!</Text>
            </View>
          </View>
          <Text role="heading" aria-level={2} style={styles.failTitle}>
            {`${copy.headline}\n${copy.title}`}
          </Text>
          <Text style={styles.failText}>{copy.body}</Text>
          <View style={styles.refund}>
            <Text style={styles.refundLabel}>{copy.refund.label}</Text>
            <Text style={styles.refundValue}>{copy.refund.value}</Text>
          </View>
        </ScrollView>
        <OverlayFooter style={styles.footer}>
          <Pressable
            role="button"
            onPress={() => (copy.action === "retry" ? void retry() : toStage())}
            style={[styles.button, styles.inkFill]}
          >
            <Text style={styles.inkLabel}>{copy.actionLabel}</Text>
          </Pressable>
        </OverlayFooter>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Header left={<BackButton onPress={back} />} />
      <ScrollView contentContainerStyle={styles.resultBody}>
        <View style={styles.photo}>
          {job.result ? (
            <ServerPhoto
              role="img"
              aria-label="완성 룩 사진"
              uri={job.result.url}
              resizeMode="contain"
              style={styles.fill}
            />
          ) : null}
        </View>
        <Text style={styles.aiNote}>{AI_IMAGE_NOTE}</Text>
        {providerNote ? <Text style={styles.aiNote}>{providerNote}</Text> : null}
        {items.length > 0 ? (
          <View aria-label="입은 옷" style={styles.worn}>
            <Text role="heading" aria-level={2} style={styles.wornTitle}>
              {`입은 옷 ${items.length}벌`}
            </Text>
            {items.map((item, index) => {
              const thumb = catalog.get(item.id)?.thumb;
              return (
                <View key={item.id} style={[styles.wornRow, index > 0 && styles.wornDivider]}>
                  <View style={styles.wornThumb}>
                    {thumb ? (
                      <Image source={thumb} resizeMode="contain" style={styles.fill} />
                    ) : null}
                  </View>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.closet}>{closetLabel(item.closet)}</Text>
                </View>
              );
            })}
          </View>
        ) : null}
        {job.resultId ? (
          <Pressable role="button" onPress={openFeedback} style={styles.feedbackButton}>
            <Text style={styles.feedbackLabel}>{RESULT_FEEDBACK_BUTTON}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <OverlayFooter style={styles.bar}>
        <Pressable
          role="button"
          aria-label={saved ? "룩북에 저장했어요" : undefined}
          disabled={busy || saved}
          onPress={() => void save("button")}
          style={[styles.button, saved ? styles.surfaceFill : styles.inkFill, busy && styles.busy]}
        >
          {saved ? (
            <Text style={styles.savedLabel}>✓ 룩북에 저장했어요</Text>
          ) : (
            <Text style={styles.inkLabel}>
              {saveState === "failed" ? "다시 저장" : "룩북에 저장"}
            </Text>
          )}
        </Pressable>
        <ShareLinkButton
          lookId={savedLookId}
          save={() => save("share")}
          busy={busy}
          toastBottom={TOAST_OVER_PHOTO}
        />
      </OverlayFooter>
      <LeaveResultSheet
        visible={leaveOpen}
        busy={busy}
        onSave={() => void save("leave")}
        onLeave={() => void leave()}
        onClose={() => setLeaveOpen(false)}
      />
      <ResultFeedbackSheet
        visible={feedbackOpen}
        reason={feedbackReason}
        note={feedbackNote}
        busy={feedbackSending}
        onChange={setFeedbackReason}
        onNoteChange={setFeedbackNote}
        onSend={() => void sendFeedback()}
        onClose={() => setFeedbackOpen(false)}
      />
    </View>
  );
}

/** 머리 줄: 왼쪽 단추와 가운데 「완성 룩」 */
function Header({ left }: { left: ReactNode }) {
  return <OverlayHeader title="완성 룩" left={left} />;
}

function BackButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable role="button" aria-label="뒤로" onPress={onPress} style={styles.backButton}>
      <BackIcon color={INK} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER },
  center: { alignItems: "center", justifyContent: "center", gap: 10 },
  // X 와 「닫기」 를 함께 누르는 영역 88×44
  closeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    width: 88,
    height: 44,
    paddingLeft: 10,
  },
  closeLabel: { fontSize: 15, fontWeight: "500", color: INK },
  backButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  makingBody: { flex: 1, paddingHorizontal: 20, paddingTop: 8, overflow: "hidden" },
  makingPhoto: {
    width: "100%",
    flexShrink: 1,
    aspectRatio: 3 / 4,
    alignSelf: "center",
    overflow: "hidden",
    borderRadius: 12,
    backgroundColor: STAGE_PINK,
  },
  track: {
    height: 4,
    marginTop: 16,
    overflow: "hidden",
    borderRadius: 2,
    backgroundColor: LINE,
  },
  fillBar: { height: 4, borderRadius: 2, backgroundColor: INK },
  makingTitle: {
    marginTop: 16,
    fontSize: 17,
    fontWeight: "600",
    color: INK,
    textAlign: "center",
  },
  makingNote: { marginTop: 8, fontSize: 13, lineHeight: 20, color: SUB, textAlign: "center" },
  footer: { backgroundColor: PAPER },
  button: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  inkFill: { backgroundColor: INK },
  surfaceFill: { backgroundColor: SURFACE },
  inkLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  surfaceLabel: { color: INK, fontSize: 16, fontWeight: "600" },
  savedLabel: { color: SUB, fontSize: 16, fontWeight: "600" },
  busy: { opacity: 0.6 },
  failBody: { paddingHorizontal: 20, paddingTop: 32, paddingBottom: 24 },
  failPreviewFrame: { alignSelf: "center", width: 120, height: 160 },
  failPreview: {
    width: 120,
    height: 160,
    overflow: "hidden",
    borderRadius: 8,
    backgroundColor: STAGE_PINK,
  },
  // 미리보기 오른쪽 아래 모서리에 걸친 지름 28 흰 원과 느낌표
  failMark: {
    position: "absolute",
    right: -14,
    bottom: -14,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    boxShadow: "0px 1px 4px rgba(21,19,20,0.12)",
  },
  failMarkLabel: { fontSize: 16, fontWeight: "700", color: SUB },
  failTitle: {
    marginTop: 24,
    fontSize: 22,
    lineHeight: 32,
    fontWeight: "700",
    color: INK,
    textAlign: "center",
  },
  failText: { marginTop: 12, fontSize: 15, lineHeight: 22, color: SUB, textAlign: "center" },
  refund: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    height: 52,
    marginTop: 24,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: SURFACE,
  },
  refundLabel: { fontSize: 15, fontWeight: "500", color: INK },
  refundValue: { fontSize: 16, fontWeight: "700", color: INK },
  // 목록 끝에 아래 고정 영역 높이만큼 빈 자리를 둔다
  resultBody: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 200 },
  photo: { aspectRatio: 3 / 4, overflow: "hidden", borderRadius: 12, backgroundColor: STAGE_PINK },
  fill: { width: "100%", height: "100%" },
  // 사진 바로 아래 회색 작은 글자 한 줄
  aiNote: { marginTop: 6, fontSize: 11, color: SUB },
  // 입은 옷 목록 다음 맨 아래 왼쪽 밑줄 글자 버튼. 누르는 높이 44
  feedbackButton: { alignSelf: "flex-start", height: 44, justifyContent: "center" },
  feedbackLabel: {
    fontSize: 13,
    fontWeight: "500",
    color: SUB,
    textDecorationLine: "underline",
  },
  worn: { marginTop: 12 },
  wornTitle: { fontSize: 16, fontWeight: "600", color: INK, marginBottom: 4 },
  wornRow: { flexDirection: "row", alignItems: "center", gap: 12, height: 64 },
  wornDivider: { borderTopWidth: 1, borderTopColor: LINE },
  wornThumb: {
    width: 48,
    height: 48,
    overflow: "hidden",
    borderRadius: 8,
    backgroundColor: PHOTO,
  },
  itemName: { flex: 1, fontSize: 14, fontWeight: "500", color: INK },
  closet: { fontSize: 12, color: SUB },
  muted: { fontSize: 13, color: SUB },
  link: { fontSize: 14, fontWeight: "700", color: INK },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff" },
});
