import { toKstDateString } from "@nuno/clock";
import {
  defaultOutfit,
  deleteSavedOutfit,
  EMPTY_HISTORY,
  firstFreeSlot,
  isSampleGarmentKey,
  isWorn,
  listRecentOutfits,
  listSavedOutfits,
  readCurrentOutfit,
  readWearStyle,
  recordRecent,
  redo,
  remember,
  renameSavedOutfit,
  replaceRecentOutfits,
  sameArrangement,
  samplePiece,
  saveOutfitToSlot,
  savedOutfitTitle,
  closetGarmentPiece,
  twinTodayLook,
  toggleGarment,
  undo,
  writeCurrentOutfit,
  type Outfit,
  type OutfitHistory,
  type OutfitPiece,
  type RecentOutfit,
  type SampleGarmentKey,
  type SavedOutfit,
} from "@nuno/outfit";
import { insertLook, type Look } from "@nuno/lookbook";
import { chooseTwin, type PresetTwinKey, type TwinParams } from "@nuno/twin";
import { finishOnboarding } from "@nuno/profile";
import type { SqlExecutor } from "@nuno/device-db";
import { listCloset, readGarment, type Garment } from "@nuno/wardrobe";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { getDeviceDb } from "./device-db";
import {
  loadCurrentTwin,
  loadTwinParams,
  onTwinChange,
  onTwinLookChange,
  twinChanged,
} from "./twin";
import { recordOutfitSaved, trackUsageWork } from "./usage";
import { onClosetChange } from "./wardrobe";

// 피팅룸 「코디」 무대의 상태. 지금 코디와 최근 코디 줄, 내 코디는 기기 판 4 에 쓰고,
// 되돌리기 기록은 앱을 켠 동안만 트윈마다 기억한다. 탭을 옮겨 와도 남는다.

export interface CoordiState {
  /** 무대 트윈. 기본은 대표 트윈이고, 룩에서 다른 트윈을 골라 열면 그 트윈이다 */
  twinKey: string;
  /** 대표 트윈. 하단 탭 얼굴과 「내 트윈」 시트의 ★ 가 이 트윈이다 */
  representative: PresetTwinKey;
  outfit: Outfit;
  canUndo: boolean;
  canRedo: boolean;
  /** 지금 트윈의 최근 코디(맨 앞이 가장 최근) */
  recents: RecentOutfit[];
  /** 내 코디 칸(1~5). 모든 트윈의 것이다. */
  saved: SavedOutfit[];
  /** 지금 트윈의 저장한 막대 값. 처음 값이 아니면 무대가 꾸민 트윈에 옷을 겹친다 */
  twinParams: TwinParams;
}

const now = () => systemClock.now().toISOString();
const today = () => toKstDateString(systemClock.now());

const histories = new Map<string, OutfitHistory>();
const listeners = new Set<() => void>();

export function onCoordiChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed(): void {
  for (const listener of listeners) listener();
}

/** 다른 화면이 코디를 바꾸고 코디 무대로 넘길 때, 코디 무대가 띄울 알림 한 건 */
export interface OutfitNotice {
  message: string;
  /** 「되돌리기」 가 다시 입힐 바꾸기 전 코디와 그때의 트윈 */
  before: Outfit;
  twinKey: string;
}

let pendingNotice: OutfitNotice | null = null;

/** 홈 추천 코디 카드처럼 코디를 바꾼 뒤 코디 무대를 열 때 부른다. 코디 무대가 무대 아래 자리에 띄운다 */
export function leaveOutfitNotice(notice: OutfitNotice): void {
  pendingNotice = notice;
}

/** 남겨 둔 알림을 꺼낸다. 한 번 꺼내면 비운다 */
export function takeOutfitNotice(): OutfitNotice | null {
  const notice = pendingNotice;
  pendingNotice = null;
  return notice;
}

// 옷장이 바뀌면(옷을 지우면 코디에서도 빠진다) 무대도 다시 읽는다.
onClosetChange(changed);

/**
 * 코디 무대가 대표 트윈 대신 그리는 트윈. 룩에서 「<이름>에게 입히기」 로 연 무대가 라우트 값으로 정하고,
 * 다른 탭이나 칸으로 옮기면 비운다(무대 위로 덮는 화면을 열 때는 둔다). 기기에 저장하지 않는다.
 * 대표 트윈이 바뀌면 비운다.
 */
let stageTwin: PresetTwinKey | null = null;
onTwinChange(() => {
  stageTwin = null;
});
// 꾸민 값을 저장하면 무대 트윈은 그대로 두고 그 모습만 다시 그린다.
onTwinLookChange(changed);

export function showTwinOnStage(key: PresetTwinKey | null): void {
  stageTwin = key;
}

/** 설정 「앱 초기화」: 기기 DB 를 비운 뒤 이 실행 동안의 기억(되돌리기 기록, 남긴 알림, 무대 트윈)도 비운다 */
export function forgetOutfitMemory(): void {
  histories.clear();
  pendingNotice = null;
  stageTwin = null;
  changed();
}

/** 코디 무대 상태. on 을 주면 그 트윈의 것, 없으면 무대 트윈(기본은 대표 트윈)의 것을 읽는다 */
export async function loadCoordi(on?: PresetTwinKey): Promise<CoordiState> {
  const representative = await loadCurrentTwin();
  const twinKey = on ?? stageTwin ?? representative;
  const { db } = await getDeviceDb();
  const [stored, recents, saved, twinParams] = await Promise.all([
    readCurrentOutfit(db, twinKey),
    listRecentOutfits(db),
    listSavedOutfits(db),
    loadTwinParams(twinKey),
  ]);
  const history = histories.get(twinKey) ?? EMPTY_HISTORY;
  return {
    twinKey,
    representative,
    outfit: stored ?? defaultOutfit(twinKey),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    recents: recents.filter((item) => item.twinKey === twinKey),
    saved,
    twinParams,
  };
}

// 바꾸기는 한 줄로 세운다. 카드를 빠르게 이어 누르거나 트윈을 바꾸는 중에 눌러도
// 앞 바꾸기가 끝난 기기의 지금 코디로 다음 코디를 계산한다.
let queue: Promise<unknown> = Promise.resolve();
function inLine<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * 지금 코디와 최근 줄을 트랜잭션 안에서 쓴다. 피팅룸 바꾸기와 온보딩 옷 고르기 단계가 함께 쓴다.
 * 되돌리기 기록이나 알림의 앞 코디에 그 사이 지운 옷장 옷이 있으면 빼고 쓴다. 쓴 코디를 돌려준다.
 */
async function writeOutfitTx(tx: SqlExecutor, twinKey: string, wanted: Outfit): Promise<Outfit> {
  const ids = new Set((await listCloset(tx, "mine")).map((garment) => garment.id));
  const outfit = wanted.filter((piece) => piece.ref.kind === "sample" || ids.has(piece.ref.id));
  const recents = await listRecentOutfits(tx);
  await writeCurrentOutfit(tx, twinKey, outfit, uuidGenerator.next(), now());
  await replaceRecentOutfits(
    tx,
    recordRecent(recents, twinKey, outfit, uuidGenerator.next()),
    now(),
  );
  return outfit;
}

async function writeOutfit(twinKey: string, wanted: Outfit): Promise<void> {
  const { db } = await getDeviceDb();
  await db.transaction((tx) => writeOutfitTx(tx, twinKey, wanted));
}

export type OutfitUpdate = Outfit | ((current: Outfit) => Outfit);

/**
 * 옷을 바꿔 입는다. 앞 코디를 되돌리기 기록에 남기고, 바꾸기 전 코디를 돌려준다(바뀐 것이 없으면 null).
 * update 가 함수면 줄 차례가 왔을 때의 지금 코디로 계산한다.
 * twinKey 를 주면 그 트윈이 지금 트윈일 때만 바꾼다(알림 「되돌리기」 가 다른 트윈에 입히지 않게).
 * 「내 코디」 불러오기와 「오늘 코디」 는 remember: false 로 기록에 쌓지 않는다(와이어프레임과 같다).
 * on 을 주면 무대 트윈 대신 그 트윈의 지금 코디를 바꾼다. 대표 트윈은 바꾸지 않는다.
 */
export function changeOutfit(
  update: OutfitUpdate,
  options: { remember?: boolean; twinKey?: string; on?: PresetTwinKey } = {},
): Promise<Outfit | null> {
  return inLine(async () => {
    const state = await loadCoordi(options.on);
    if (options.twinKey && options.twinKey !== state.twinKey) return null;
    const next = typeof update === "function" ? update(state.outfit) : update;
    // 같은 옷이라도 「옷 조정」 값이나 겹침 순서가 다르면 바꾼다.
    if (sameArrangement(state.outfit, next)) return null;
    if (options.remember !== false) {
      histories.set(
        state.twinKey,
        remember(histories.get(state.twinKey) ?? EMPTY_HISTORY, state.outfit),
      );
    }
    await writeOutfit(state.twinKey, next);
    changed();
    return state.outfit;
  });
}

/** 「이전 코디」, 「다음 코디」. 기록이 없으면 false. */
export function stepOutfit(direction: "undo" | "redo"): Promise<boolean> {
  return inLine(async () => {
    const state = await loadCoordi();
    const history = histories.get(state.twinKey) ?? EMPTY_HISTORY;
    const result = direction === "undo" ? undo(history, state.outfit) : redo(history, state.outfit);
    if (!result) return false;
    histories.set(state.twinKey, result.history);
    await writeOutfit(state.twinKey, result.outfit);
    changed();
    return true;
  });
}

/** 홈 「오늘 코디」 와 내 코디 「오늘 뭐 입지」: 무대 트윈의 오늘 룩을 그 트윈에 입힌다. */
export async function wearTodayLook(): Promise<void> {
  const { twinKey } = await loadCoordi();
  const look = twinTodayLook(twinKey);
  if (look) await changeOutfit(look.items.map(samplePiece), { remember: false, twinKey });
}

export function todayLookOf(twinKey: string) {
  return twinTodayLook(twinKey);
}

export type SaveResult = { kind: "saved"; count: number } | { kind: "full" } | { kind: "empty" };

/** 「지금 코디 담기」: 첫 빈 칸에 담는다. 다 찼으면 full, 옷이 없으면 empty. */
export function saveCurrentOutfit(): Promise<SaveResult> {
  return inLine(async () => {
    const state = await loadCoordi();
    if (state.outfit.length === 0) return { kind: "empty" };
    const slot = firstFreeSlot(state.saved.map((item) => item.slot));
    if (slot === null) return { kind: "full" };
    await putSaved(state.twinKey, state.outfit, slot, savedOutfitTitle(today()));
    trackUsageWork(recordSavedOutfit(state.outfit));
    return { kind: "saved", count: state.saved.length + 1 };
  });
}

/** 「이 칸에 덮어쓰기」 */
export function overwriteSavedSlot(slot: number): Promise<void> {
  return inLine(async () => {
    const state = await loadCoordi();
    await putSaved(state.twinKey, state.outfit, slot, savedOutfitTitle(today()));
    trackUsageWork(recordSavedOutfit(state.outfit));
  });
}

/** 담은 코디의 옷마다 옷장 칸을 찾아 사용 이벤트로 적는다. 기본 제공 옷과 지운 옷은 칸이 없다 */
async function recordSavedOutfit(outfit: Outfit): Promise<void> {
  try {
    const { db } = await getDeviceDb();
    const closets = await Promise.all(
      outfit.map(async (piece) =>
        piece.ref.kind === "garment"
          ? ((await readGarment(db, piece.ref.id))?.closet ?? null)
          : null,
      ),
    );
    recordOutfitSaved(closets);
  } catch {
    // 사용 이벤트를 적지 못해도 코디 저장은 그대로다.
  }
}

function putSavedTx(tx: SqlExecutor, twinKey: string, outfit: Outfit, slot: number, title: string) {
  return saveOutfitToSlot(tx, { id: uuidGenerator.next(), slot, title, twinKey, outfit }, now());
}

async function putSaved(twinKey: string, outfit: Outfit, slot: number, title: string) {
  const { db } = await getDeviceDb();
  await db.transaction((tx) => putSavedTx(tx, twinKey, outfit, slot, title));
  changed();
}

export async function renameSaved(id: string, title: string): Promise<void> {
  const { db } = await getDeviceDb();
  await renameSavedOutfit(db, id, title, now());
  changed();
}

/**
 * 「코디 메뉴」 의 「다른 트윈에 입히기」: 고른 트윈으로 바꾸고 그 트윈의 지금 코디를 담은 코디로 쓴다.
 * 「내 코디」 불러오기와 같이 되돌리기 기록에는 쌓지 않는다. 바꾸기 줄 안에서 해 앞 바꾸기가 새 트윈에 입혀지지 않게 한다.
 */
export function wearOutfitOnTwin(twinKey: PresetTwinKey, outfit: Outfit): Promise<void> {
  return inLine(async () => {
    const { db } = await getDeviceDb();
    // 트윈만 바뀌고 코디는 안 옮겨지는 반쪽 저장이 없게 한 트랜잭션에서 쓰고, 커밋한 뒤에 알린다.
    await db.transaction(async (tx) => {
      await chooseTwin(tx, twinKey);
      await writeOutfitTx(tx, twinKey, outfit);
    });
    twinChanged();
    changed();
  });
}

export async function deleteSaved(id: string): Promise<void> {
  const { db } = await getDeviceDb();
  await db.transaction((tx) => deleteSavedOutfit(tx, id));
  changed();
}

/** 옷장 옷을 무대 옷으로 바꾸는 한 곳. 자리 규칙은 outfit 도메인의 closetGarmentPiece 가 맡는다. */
export function garmentPiece(
  garment: Pick<Garment, "id" | "category" | "accessorySpot">,
): OutfitPiece {
  return closetGarmentPiece(garment);
}

/** 옷 상세 「트윈에 입혀 보기」, 담은 뒤 「이 옷으로 코디하기」: 그 옷을 지금 코디에 입힌다(같은 종류는 바뀐다). */
export async function wearGarment(id: string): Promise<void> {
  const { db } = await getDeviceDb();
  const garment = await readGarment(db, id);
  if (!garment || garment.closet !== "mine") return;
  const piece = garmentPiece(garment);
  await changeOutfit((current) =>
    isWorn(current, piece.ref) ? current : toggleGarment(current, piece),
  );
}

/**
 * 온보딩을 끝낸다. 온보딩 「완성 룩이에요」 의 룩북 저장 시트에서 부르면(look 이 있으면)
 * 룩 한 장, 지금 코디, 최근 줄, 「내 코디」 빈 첫 칸 「첫 코디」 를 한 트랜잭션에 쓰고 온보딩을 끝낸다.
 * 룩 ID 는 시트를 열 때 정한다. 같은 룩이 이미 있으면(저장 단추 연타) 나머지를 모두 건너뛴다.
 * look 이 없으면(「건너뛰기」) 끝만 적는다. 세 컨텍스트의 쓰기를 트랜잭션 하나로 묶는다.
 */
export async function finishOnboardingOutfit(look: Look | null): Promise<void> {
  const { db } = await getDeviceDb();
  await db.transaction(async (tx) => {
    if (look) {
      if (!(await insertLook(tx, look))) return;
      const outfit = look.items.map((item) => samplePiece(item.sampleKey as SampleGarmentKey));
      const written = await writeOutfitTx(tx, look.twinKey, outfit);
      const slot = firstFreeSlot((await listSavedOutfits(tx)).map((item) => item.slot));
      if (slot !== null) await putSavedTx(tx, look.twinKey, written, slot, "첫 코디");
    }
    await finishOnboarding(tx);
  });
  changed();
}

/**
 * 룩의 입은 옷 시트 「트윈에 입혀 보기 N」, 룩 크게 보기 「트윈에 입혀 보기」: 고른 견본 옷만 지금 코디 위에 입힌다.
 * 같은 종류는 바뀌고, 고르지 않은 종류는 입던 옷을 그대로 둔다. 되돌리기 기록에 쌓인다.
 * twinKey 를 주면 그 트윈의 지금 코디에 입힌다(「입힐 트윈 선택」). 대표 트윈은 바꾸지 않는다.
 */
export function wearSamples(
  keys: readonly string[],
  twinKey?: PresetTwinKey,
): Promise<Outfit | null> {
  return changeOutfit(
    (current) =>
      keys.reduce<Outfit>((outfit, key) => {
        const piece = samplePiece(key as SampleGarmentKey);
        return isWorn(outfit, piece.ref) ? outfit : toggleGarment(outfit, piece);
      }, current),
    { on: twinKey },
  );
}

/**
 * 룩북 크게 보기 「트윈에 입혀 보기」 와 입은 옷 시트: 룩 옷 키(`s:<견본 키>`, `g:<옷 ID>`)의 옷을 지금 코디 위에 입힌다.
 * 옷장 옷은 「내 옷」 칸에 남아 있을 때만 입힌다. 같은 종류는 바뀌고 되돌리기 기록에 쌓인다. 입힌 벌 수를 돌려준다.
 * twinKey 를 주면 그 트윈의 지금 코디에 입힌다(「입힐 트윈 선택」). 대표 트윈은 바꾸지 않는다.
 * wears 는 룩 옷 키마다 만들 때 고른 착용 방식이다. 새로 입히는 옷에만 그 옷 자리에 맞는 값을 옮긴다.
 */
export async function wearLookItems(
  keys: readonly string[],
  twinKey?: PresetTwinKey,
  wears: ReadonlyMap<string, string | undefined> = new Map(),
): Promise<number> {
  const { db } = await getDeviceDb();
  const pieces: OutfitPiece[] = [];
  const withWear = (key: string, piece: OutfitPiece): OutfitPiece => {
    const wear = readWearStyle(piece.slot, wears.get(key));
    return wear ? { ...piece, wear } : piece;
  };
  for (const key of keys) {
    const id = key.slice(2);
    if (key.startsWith("s:") && isSampleGarmentKey(id)) {
      pieces.push(withWear(key, samplePiece(id)));
    } else if (key.startsWith("g:")) {
      const garment = await readGarment(db, id);
      if (garment?.closet !== "mine") continue;
      pieces.push(withWear(key, garmentPiece(garment)));
    }
  }
  if (pieces.length === 0) return 0;
  await changeOutfit(
    (current) =>
      pieces.reduce<Outfit>(
        (outfit, piece) => (isWorn(outfit, piece.ref) ? outfit : toggleGarment(outfit, piece)),
        current,
      ),
    { on: twinKey },
  );
  return pieces.length;
}

/** 「저장」 화면 「입혀 본 코디」 탭: 대표 트윈과 그 트윈의 최근 코디(맨 앞이 가장 최근) */
export async function loadTriedOutfits(): Promise<{ twinKey: PresetTwinKey; recents: RecentOutfit[] }> {
  const twinKey = await loadCurrentTwin();
  const state = await loadCoordi(twinKey);
  return { twinKey, recents: state.recents };
}

/**
 * 「입혀 본 코디」 칸을 눌렀을 때: 대표 트윈에 그 코디를 다시 입히고, 「코디」 무대도 대표 트윈으로 연다.
 * 바뀌었으면 「되돌리기」 가 붙은 알림을 남긴다. 이미 그 코디를 입었으면 알림 없이 false 다.
 */
export async function rewearTriedOutfit(outfit: Outfit, message: string): Promise<boolean> {
  const twinKey = await loadCurrentTwin();
  showTwinOnStage(null);
  const before = await changeOutfit(outfit, { on: twinKey });
  if (!before) return false;
  leaveOutfitNotice({ message, before, twinKey });
  return true;
}
