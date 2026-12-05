import {
  CLOSET_SLOT_LIMIT,
  closetHasRoom,
  countCloset,
  defaultGarmentName,
  draftStepTrail,
  deleteGarment,
  deleteGarmentDraft,
  forgetStoredOriginal,
  insertGarment,
  listCloset,
  listGarmentFeedSources,
  listGarmentDraftIds,
  listGarmentDrafts,
  listGarmentIds,
  listRecentGarments,
  listStoredOriginals,
  moveGarments,
  NO_EDITS,
  normalizeGarmentName,
  normalizeLinkUrl,
  parseMeasurements,
  parsePriceKrw,
  readGarment,
  saveGarmentDraft,
  searchGarments,
  setFavorite,
  similarGarments,
  storedAccessorySpot,
  updateGarmentFit,
  type ClosetCounts,
  type ClosetKey,
  type DraftForm,
  type Garment,
  type GarmentDraftStep,
  type GarmentEdits,
  type GarmentFit,
  type GarmentMethod,
  type PreparedPhoto,
  type RenderedGarment,
  type SimilarCandidate,
} from "@nuno/wardrobe";
import {
  isSampleGarmentKey,
  removeGarmentFromOutfits,
  SAMPLE_GARMENTS,
  type SampleGarmentKey,
} from "@nuno/outfit";
import { NICKNAME_BATCH_LIMIT } from "@nuno/social";
import { abandonedStep, ADD_SECONDS_MAX, secondsBetween } from "@nuno/usage";
import { apiRequest, hasApiServer } from "../adapters/api-client";
import { copyText } from "../adapters/clipboard";
import { garmentMedia } from "../adapters/garment-media";
import { pickPhoto, type PickedPhoto } from "../adapters/photo-picker";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { canUseProfileFollow, onAccountChange, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { recordUsage } from "./usage";

/** 옷 카드가 그릴 그림 주소를 붙인 옷 */
export interface GarmentCard extends Garment {
  thumbUri: string;
}

const now = () => systemClock.now().toISOString();

// 옷장이 바뀌면 지금 보이는 옷장, 홈, 옷 상세가 다시 읽는다. 「되돌리기」 처럼 다른 화면에서 눌린 동작도 반영된다.
const closetListeners = new Set<() => void>();

export function onClosetChange(listener: () => void): () => void {
  closetListeners.add(listener);
  return () => closetListeners.delete(listener);
}

/** 다른 조립 모듈(룩북의 「옷장에 담기」)이 옷장을 바꾼 뒤 부른다 */
export function notifyClosetChanged(): void {
  closetChanged();
}

function closetChanged(): void {
  for (const listener of closetListeners) listener();
}

async function withThumb(garment: Garment): Promise<GarmentCard> {
  return { ...garment, thumbUri: await garmentMedia.resolve(garment.thumbPath) };
}

export interface ClosetView {
  counts: ClosetCounts;
  garments: GarmentCard[];
}

export async function loadCloset(closet: ClosetKey): Promise<ClosetView> {
  const { db } = await getDeviceDb();
  const [counts, garments] = await Promise.all([countCloset(db), listCloset(db, closet)]);
  return { counts, garments: await Promise.all(garments.map(withThumb)) };
}

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 닉네임 묶음 주소 한 번을 읽는 시간 한도. 넘으면 그 묶음 글쓴이의 출처 글을 숨긴다 */
const FEED_SOURCE_TIMEOUT_MS = 8000;

/**
 * 「담은 옷」 카드의 「<닉네임> 피드에서」 에 쓸 글쓴이의 지금 닉네임(옷 ID 별).
 * 담을 때 적어 둔 닉네임은 쓰지 않는다. 서버 닉네임 묶음 주소가 글쓴이 프로필을 지금 볼 수 있을 때만 닉네임을 준다.
 * 그래서 계정 삭제, 비공개 전환, 어느 쪽이든 차단한 사이면 숨고, 닉네임을 바꾸면 새 닉네임이 보인다.
 * 칸에 들어올 때마다 다시 읽는다(기억해 두면 차단과 비공개 전환을 바로 반영하지 못한다).
 * 옷 목록과 따로 늦게 붙인다. 읽지 못한 묶음의 글쓴이 옷은 빠진다.
 */
export async function loadFeedSourceNicknames(
  garmentIds: readonly string[],
): Promise<Record<string, string>> {
  const { db } = await getDeviceDb();
  const sources = await listGarmentFeedSources(db, [...garmentIds]);
  if (sources.size === 0) return {};
  const token = await sessionToken();
  if (!token || !(await canUseProfileFollow())) return {};
  // 서버는 UUID 꼴이 아닌 ID 가 하나라도 있으면 묶음 전체를 거절하고, 답의 키는 소문자다. 그래서 묶기 전에 걸러 내고 소문자로 맞춘다.
  const authors = [
    ...new Set(
      [...sources.values()]
        .map((source) => source.userId.toLowerCase())
        .filter((userId) => USER_ID_PATTERN.test(userId)),
    ),
  ];
  const batches: string[][] = [];
  for (let start = 0; start < authors.length; start += NICKNAME_BATCH_LIMIT) {
    batches.push(authors.slice(start, start + NICKNAME_BATCH_LIMIT));
  }
  const current = new Map<string, string>();
  await Promise.all(
    batches.map(async (ids) => {
      const result = await apiRequest<{ nicknames: Record<string, string> }>(
        `/v1/users/nicknames?ids=${ids.map(encodeURIComponent).join(",")}`,
        { token, timeoutMs: FEED_SOURCE_TIMEOUT_MS },
      ).catch(() => null);
      if (!result?.ok) return;
      for (const [userId, nickname] of Object.entries(result.data.nicknames)) {
        if (nickname) current.set(userId, nickname);
      }
    }),
  );
  const visible: Record<string, string> = {};
  for (const [garmentId, source] of sources) {
    const nickname = current.get(source.userId.toLowerCase());
    if (nickname) visible[garmentId] = nickname;
  }
  return visible;
}

/** 홈 「최근 추가한 옷」 탭: 두 칸을 합쳐 마지막에 추가한 옷부터 12벌 */
export const RECENT_GARMENT_LIMIT = 12;

export async function loadRecentGarments(): Promise<ClosetView> {
  const { db } = await getDeviceDb();
  const [counts, garments] = await Promise.all([
    countCloset(db),
    listRecentGarments(db, RECENT_GARMENT_LIMIT),
  ]);
  return { counts, garments: await Promise.all(garments.map(withThumb)) };
}

/** 옷 추가 완료 화면의 「내 옷장 N / 100칸」 에 쓰는 칸별 옷 수 */
export async function loadClosetCounts(): Promise<ClosetCounts> {
  const { db } = await getDeviceDb();
  return countCloset(db);
}

// ── 옷장 칸 상한 ─────────────────────────────────────────────
// 상한의 정본은 서버 골드 원장이다(`GET /v1/closet-slots`). 가입 전에는 기본 100칸으로 본다.
// 가입 뒤에는 마지막으로 받은 상한을 메모리에 둔다. 한 번도 받지 못했으면 옷 넣기를 막지 않는다.

let slotLimit: number | null = null;
let slotLimitLoading: Promise<number | null> | null = null;
const slotLimitListeners = new Set<() => void>();

function setSlotLimit(next: number | null): void {
  slotLimit = next;
  for (const listener of slotLimitListeners) listener();
}

// 로그인하거나 로그아웃하면 앞 계정의 상한을 버린다.
onAccountChange(() => {
  slotLimitLoading = null;
  setSlotLimit(null);
});

export function onClosetSlotLimitChange(listener: () => void): () => void {
  slotLimitListeners.add(listener);
  return () => slotLimitListeners.delete(listener);
}

/** 「내 옷장 N / M칸」 의 M. 상한을 받지 못했으면 기본 칸 수를 보인다 */
export function closetSlotLimitForLabel(): number {
  return slotLimit ?? CLOSET_SLOT_LIMIT;
}

/** 서버 상한을 다시 읽는다. 가입 전이면 기본 칸 수, 읽지 못하면 null(마지막 값은 그대로 둔다) */
export function refreshClosetSlotLimit(): Promise<number | null> {
  slotLimitLoading ??= (async () => {
    const token = hasApiServer() ? await sessionToken() : null;
    if (!token) {
      setSlotLimit(null);
      return CLOSET_SLOT_LIMIT;
    }
    const result = await apiRequest<{ limit: number }>("/v1/closet-slots", { token });
    if (!result.ok) return null;
    setSlotLimit(result.data.limit);
    return result.data.limit;
  })().finally(() => {
    slotLimitLoading = null;
  });
  return slotLimitLoading;
}

export interface ClosetRoom {
  hasRoom: boolean;
  /** 두 칸을 합친 옷 수 */
  used: number;
  limit: number;
}

/** 옷장에 adding 벌을 더 넣을 자리가 있나. 가입했는데 상한을 아직 받지 않았으면 한 번 읽어 본다 */
export async function checkClosetRoom(adding: number): Promise<ClosetRoom> {
  const { db } = await getDeviceDb();
  const counts = await countCloset(db);
  const used = counts.mine + counts.wanted;
  const token = hasApiServer() ? await sessionToken() : null;
  let limit: number | null = CLOSET_SLOT_LIMIT;
  if (token) limit = slotLimit ?? (await refreshClosetSlotLimit());
  return {
    hasRoom: closetHasRoom(used, limit, adding),
    used,
    limit: limit ?? CLOSET_SLOT_LIMIT,
  };
}

export type BuyClosetSlotsResult =
  | { kind: "bought"; used: number; limit: number }
  | { kind: "short" }
  | { kind: "signedOut" }
  | { kind: "mismatch" }
  /** 서버에 닿지 못했거나 5xx. 같은 요청 ID 로 다시 보내도 된다 */
  | { kind: "unreachable" }
  | { kind: "failed" };

/** 「옷장 칸 추가」 시트 하나의 요청 ID. 닿지 못해 다시 누르면 같은 ID 를 보내 서버가 한 번만 받는다 */
export function newClosetSlotRequestId(): string {
  return `slots-${uuidGenerator.next()}`;
}

/** 「4골드 사용」. requestId 는 시트가 열린 동안 같은 값을 넘긴다 */
export async function buyClosetSlots(requestId: string): Promise<BuyClosetSlotsResult> {
  const token = hasApiServer() ? await sessionToken() : null;
  if (!token) return { kind: "signedOut" };
  const result = await apiRequest<{ limit: number }>("/v1/closet-slots", {
    method: "POST",
    token,
    body: { requestId },
  });
  if (!result.ok) {
    if (result.error === "insufficient_gold") return { kind: "short" };
    if (result.error === "request_mismatch") return { kind: "mismatch" };
    return result.status === 0 || result.status >= 500
      ? { kind: "unreachable" }
      : { kind: "failed" };
  }
  setSlotLimit(result.data.limit);
  const { db } = await getDeviceDb();
  const counts = await countCloset(db);
  return { kind: "bought", used: counts.mine + counts.wanted, limit: result.data.limit };
}

export async function toggleFavorite(id: string, favorite: boolean): Promise<void> {
  const { db } = await getDeviceDb();
  await setFavorite(db, id, favorite, now());
  closetChanged();
}

/** 고른 옷을 다른 칸으로 옮긴다. 「되돌리기」 는 같은 함수로 원래 칸에 돌려놓는다. */
export async function moveToCloset(ids: readonly string[], to: ClosetKey): Promise<number> {
  const { db } = await getDeviceDb();
  const moved = await db.transaction((tx) => moveGarments(tx, ids, to, now()));
  closetChanged();
  return moved;
}

/** 옷 상세 공유 버튼: 판매처 링크를 클립보드에 쓴다. 쓰지 못하면 false 다 */
export const copyGarmentLink = (url: string): Promise<boolean> => copyText(url);

export interface GarmentDetail extends GarmentCard {
  cutoutUri: string;
}

export async function loadGarment(id: string): Promise<GarmentDetail | null> {
  const { db } = await getDeviceDb();
  const garment = await readGarment(db, id);
  if (!garment) return null;
  const card = await withThumb(garment);
  return { ...card, cutoutUri: await garmentMedia.resolve(garment.cutoutPath) };
}

/** 「검색」 의 「상품」 묶음: 두 칸 옷 중 검색어에 맞는 옷만 카드 그림 주소와 함께 읽는다. 「내 옷」 을 앞에 둔다 */
export async function searchGarmentCards(query: string): Promise<GarmentCard[]> {
  const { db } = await getDeviceDb();
  const [mine, wanted] = await Promise.all([listCloset(db, "mine"), listCloset(db, "wanted")]);
  // 그림 주소는 맞은 옷에만 만든다. 웹에서는 주소 하나마다 OPFS 파일을 연다.
  return Promise.all(searchGarments([...mine, ...wanted], query).map(withThumb));
}

/** 「유사 상품」 시트의 카드 하나. 옷장 옷은 카드 그림과 칸, 기본 제공 옷은 견본 키를 함께 준다 */
export type SimilarItem =
  | { kind: "closet"; id: string; name: string; closet: ClosetKey; thumbUri: string }
  | { kind: "sample"; id: string; name: string; sampleKey: SampleGarmentKey };

/**
 * 옷 상세 「유사 상품 비교」: 그 옷과 같은 분류의 비슷한 옷. 후보는 두 칸 옷장 옷과 기본 제공 옷이다.
 * 기본 제공 옷은 색 칸이 없어 색을 null 로 넘긴다. 점수와 고르기는 wardrobe 도메인이 한다.
 */
export async function loadSimilarGarments(id: string): Promise<SimilarItem[]> {
  const { db } = await getDeviceDb();
  const target = await readGarment(db, id);
  if (!target) return [];
  const [mine, wanted] = await Promise.all([listCloset(db, "mine"), listCloset(db, "wanted")]);
  const closetGarments = new Map([...mine, ...wanted].map((garment) => [garment.id, garment]));
  const asCandidate = (garment: Garment): SimilarCandidate => ({
    id: garment.id,
    kind: "closet",
    category: garment.category,
    color: garment.color,
    name: garment.name,
  });
  const samples: SimilarCandidate[] = Object.keys(SAMPLE_GARMENTS)
    .filter(isSampleGarmentKey)
    .map((key) => ({
      id: `s:${key}`,
      kind: "sample",
      category: SAMPLE_GARMENTS[key].category,
      color: null,
      name: SAMPLE_GARMENTS[key].name,
    }));
  const picked = similarGarments(asCandidate(target), [
    ...[...closetGarments.values()].map(asCandidate),
    ...samples,
  ]);
  const items = await Promise.all(
    picked.map(async (candidate): Promise<SimilarItem | null> => {
      const garment = closetGarments.get(candidate.id);
      if (candidate.kind === "closet" && garment) {
        const card = await withThumb(garment);
        return {
          kind: "closet",
          id: card.id,
          name: card.name,
          closet: card.closet,
          thumbUri: card.thumbUri,
        };
      }
      const sampleKey = candidate.id.slice(2);
      return isSampleGarmentKey(sampleKey)
        ? { kind: "sample", id: candidate.id, name: candidate.name, sampleKey }
        : null;
    }),
  );
  return items.filter((item): item is SimilarItem => item !== null);
}

/** 피팅룸 「코디」 옷 목록과 무대: 그 칸 옷을 카드 그림과 누끼 그림 주소와 함께 읽는다. */
export async function loadClosetImages(closet: ClosetKey): Promise<GarmentDetail[]> {
  const { db } = await getDeviceDb();
  const garments = await listCloset(db, closet);
  return Promise.all(
    garments.map(async (garment) => ({
      ...(await withThumb(garment)),
      cutoutUri: await garmentMedia.resolve(garment.cutoutPath),
    })),
  );
}

/** 「치수 수정」 의 「저장」 */
export async function saveGarmentFit(id: string, fit: GarmentFit): Promise<void> {
  const { db } = await getDeviceDb();
  await updateGarmentFit(db, id, fit, now());
  closetChanged();
}

/** 화면들이 새 목록을 읽기 전에 낡은 그림 주소를 한 번 더 그릴 수 있어, 그림 파일은 이만큼 뒤에 지운다. */
const FILE_REMOVE_DELAY_MS = 3000;

/** 「옷 지우기」: 기록을 먼저 지우고 그림 파일을 지운다. 파일이 남아도 옷장에는 보이지 않는다. */
export async function removeGarment(id: string): Promise<void> {
  const { db } = await getDeviceDb();
  // 옷장에서 지운 옷은 지금 코디, 내 코디, 최근 코디에서도 뺀다.
  await db.transaction(async (tx) => {
    await deleteGarment(tx, id);
    await removeGarmentFromOutfits(tx, id, now());
  });
  closetChanged();
  setTimeout(() => void garmentMedia.remove(id), FILE_REMOVE_DELAY_MS);
}

let originalsSwept: Promise<void> | undefined;

/**
 * 앱을 켤 때 한 번 부른다. 원본 사진을 옷 폴더에 쓰던 앱이 남긴 원본 파일을 지우고(「사진 보관 안내」),
 * 옷 행이 없는 옷 폴더와 초안 행이 없는 초안 폴더, 폴더가 없거나 읽을 수 없는 초안 행을 지운다.
 * 담기 도중 앱이 꺼지면 그림 파일만 남거나 초안 폴더만 남는다. 손보던 중 구운 미리보기도 남는다.
 */
export function removeLeftoverOriginals(): Promise<void> {
  originalsSwept ??= (async () => {
    const { db } = await getDeviceDb();
    for (const { id, originalPath } of await listStoredOriginals(db)) {
      await garmentMedia.removeFile(originalPath);
      await forgetStoredOriginal(db, id);
    }
    // 폴더를 먼저 읽고 행을 읽는다. 그 사이에 담긴 옷은 행이 있어 지우지 않는다.
    const folders = await garmentMedia.listFolders();
    const garmentIds = new Set(await listGarmentIds(db));
    for (const id of folders.garmentIds) {
      if (!garmentIds.has(id)) await garmentMedia.remove(id);
    }
    if (!garmentMedia.keepsDrafts) return;
    await runDraftWork(async () => {
      const kept = new Set(folders.draftIds);
      const readable = new Set(
        (await listGarmentDrafts(db)).filter((row) => kept.has(row.id)).map((row) => row.id),
      );
      for (const id of await listGarmentDraftIds(db)) {
        if (!readable.has(id) && id !== draft?.id) await deleteGarmentDraft(db, id);
      }
      for (const id of folders.draftIds) {
        if (!readable.has(id) && id !== draft?.id) await garmentMedia.removeDraft(id);
      }
      // 앞서 앱이 꺼지며 남긴 미리보기다. 지금 손보는 옷이 있으면 그 미리보기가 화면에 있어 두고 간다.
      if (!draft) await garmentMedia.clearPreviews();
    });
  })().catch(() => {
    originalsSwept = undefined;
  });
  return originalsSwept;
}

// ── 옷 넣기 네 단계 ─────────────────────────────────────────────

/**
 * 손보기 중인 옷. 사진을 고를 때 만들고, 담거나 나가면 비운다.
 * 아이폰은 기기 DB `garment_drafts` 와 초안 폴더에 남겨, 앱이 꺼져도 옷장의 「이어서 하기」 로 다시 연다.
 */
export interface GarmentDraft {
  id: string;
  method: GarmentMethod;
  /** 지금 열린 단계. 다시 열 때 이 화면까지 쌓는다 */
  step: GarmentDraftStep;
  photo: PreparedPhoto;
  edits: GarmentEdits;
  /** 「다음」 으로 넘길 때 구운 누끼 */
  rendered: RenderedGarment | null;
  /** 3 / 4, 4 / 4 에 적은 값. 앞 화면에 갔다 와도 남는다. */
  form: DraftForm | null;
  /** 「배경을 지우지 못했어요」 에서 원본 손보기를 골랐는지. 다시 열면 실패 화면을 건너뛴다 */
  originalChosen: boolean;
}

export type { DraftForm };

let draft: GarmentDraft | null = null;
/** 사진을 고른 시각. 「옷 추가 완료」 의 걸린 초를 센다 */
let draftStartedAt: Date | null = null;
/** 담기를 마친 초안 ID. 이 초안을 비울 때는 「옷 추가 중단」 을 적지 않는다 */
let savedDraftId: string | null = null;
/** 담기를 시작한 초안 ID. 담는 동안과 담은 뒤에는 초안 행을 다시 쓰지 않는다 */
let savingDraftId: string | null = null;

// 초안 행과 초안 폴더 일은 차례로 한다. 지운 뒤에 앞서 걸린 쓰기가 행을 되살리지 않게 하려고서다.
let draftWork: Promise<void> = Promise.resolve();

function runDraftWork(work: () => Promise<void>): Promise<void> {
  const next = draftWork.then(work);
  draftWork = next.catch(() => undefined);
  return next;
}

let draftWriteQueued = false;

/**
 * 지금 초안을 행에 쓴다. 붓 한 획, 자르기 끌기, 글자 하나마다 불려도 밀린 쓰기는 하나로 모은다.
 * 쓸 때 지금 초안을 읽으므로 그 사이 비운 초안은 쓰지 않는다.
 */
function writeDraft(): void {
  if (!garmentMedia.keepsDrafts || draftWriteQueued) return;
  draftWriteQueued = true;
  void runDraftWork(async () => {
    draftWriteQueued = false;
    const current = draft;
    if (!current || current.id === savingDraftId) return;
    const { originalPath, cutoutPath } = current.photo;
    if (!originalPath || !cutoutPath) return;
    const { db } = await getDeviceDb();
    await saveGarmentDraft(
      db,
      {
        id: current.id,
        method: current.method,
        step: current.step,
        originalPath,
        cutoutPath,
        photo: { ...current.photo, originalChosen: current.originalChosen },
        edits: current.edits,
        form: current.form,
      },
      now(),
    );
  }).catch(() => undefined);
}

// 초안 행을 지우면 옷장 「손보던 옷이 있어요」 줄이 다시 읽는다. 「나가기」 로 닫힌 화면이 초안을 비우는 때는 옷장이 다시 보인 뒤다.
const storedDraftListeners = new Set<() => void>();

/** 설정 「앱 초기화」: 기기 DB 를 비운 뒤 메모리에 남은 옷 초안과 옷장 칸 상한을 비운다 */
export function forgetGarmentMemory(): void {
  draft = null;
  draftStartedAt = null;
  savedDraftId = null;
  slotLimitLoading = null;
  setSlotLimit(null);
  closetChanged();
  for (const listener of storedDraftListeners) listener();
}

export function onStoredDraftChange(listener: () => void): () => void {
  storedDraftListeners.add(listener);
  return () => storedDraftListeners.delete(listener);
}

/** 초안 행과 초안 폴더를 지운다. 행을 먼저 지운다. 폴더만 남으면 앱을 켤 때 지운다 */
function removeStoredDraft(id: string): Promise<void> {
  return runDraftWork(async () => {
    if (garmentMedia.keepsDrafts) {
      const { db } = await getDeviceDb();
      await deleteGarmentDraft(db, id);
    }
    await garmentMedia.removeDraft(id);
  }).finally(() => {
    for (const listener of storedDraftListeners) listener();
  });
}

/** 앱이 꺼지기 전 손보던 옷의 미리보기를 지운다. 지금 손보는 옷이 있으면 그 화면이 쓰고 있어 두고 간다 */
function clearLeftoverPreviews(): Promise<void> {
  return runDraftWork(async () => {
    if (!draft) await garmentMedia.clearPreviews();
  });
}

export function currentDraft(): GarmentDraft | null {
  return draft;
}

export function updateDraft(
  patch: Partial<Omit<GarmentDraft, "id" | "method" | "photo" | "step">>,
): void {
  if (!draft) return;
  // 구운 그림을 바꾸거나 비우면 앞 그림 주소를 놓는다.
  const old = draft.rendered?.cutoutUri;
  if ("rendered" in patch && old && old !== patch.rendered?.cutoutUri) garmentMedia.release(old);
  draft = { ...draft, ...patch };
  if ("edits" in patch || "form" in patch || "originalChosen" in patch) writeDraft();
}

/** 단계 화면이 열릴 때 부른다. 앱이 꺼진 뒤 다시 열 단계다 */
export function markDraftStep(step: GarmentDraftStep): void {
  if (!draft || draft.step === step) return;
  draft = { ...draft, step };
  writeDraft();
}

/** 담거나 나가면 초안과 그 그림 주소를 놓아주고, 초안 행과 고른 원본 사진 사본(초안 폴더)을 지운다. */
export function clearDraft(): void {
  if (draft && draft.id !== savedDraftId) {
    recordUsage({
      name: "garment_add_abandoned",
      props: {
        step: abandonedStep({ rendered: draft.rendered !== null, form: draft.form !== null }),
      },
    });
  }
  if (draft) {
    void removeStoredDraft(draft.id).catch(() => undefined);
    garmentMedia.release(draft.photo.originalUri);
    garmentMedia.release(draft.photo.cutoutUri);
    if (draft.rendered) garmentMedia.release(draft.rendered.cutoutUri);
  }
  draft = null;
}

/** 옷장 「손보던 옷이 있어요」 줄에 보일 초안. 마지막에 고친 초안 하나다 */
export interface StoredDraftSummary {
  id: string;
  step: GarmentDraftStep;
}

export async function loadStoredDraft(): Promise<StoredDraftSummary | null> {
  if (!garmentMedia.keepsDrafts) return null;
  // 앱을 켤 때 정리가 끝난 뒤에 읽는다. 폴더가 없는 행을 줄로 보이지 않게 하려고서다.
  await removeLeftoverOriginals();
  await draftWork;
  const { db } = await getDeviceDb();
  const [latest] = await listGarmentDrafts(db);
  return latest ? { id: latest.id, step: latest.step } : null;
}

/** 손보던 옷 줄의 「삭제」 */
export async function discardStoredDraft(id: string): Promise<void> {
  if (draft?.id === id) {
    clearDraft();
    await draftWork;
    return;
  }
  await removeStoredDraft(id);
  await clearLeftoverPreviews();
}

export type ResumeResult =
  | { kind: "ready"; trail: GarmentDraftStep[] }
  /** 초안 파일을 읽지 못했다. 초안은 지웠다 */
  | { kind: "missing" };

/**
 * 「이어서 하기」: 초안 행을 읽어 사진 경로를 화면 주소로 바꾸고, 3 / 4 이상이면 누끼를 다시 굽는다.
 * trail 은 화면이 차례로 쌓을 단계다.
 */
export async function resumeGarmentDraft(id: string): Promise<ResumeResult> {
  if (draft?.id === id)
    return { kind: "ready", trail: draftStepTrail(draft.step, draft.photo.hadPerson) };
  const { db } = await getDeviceDb();
  const row = (await listGarmentDrafts(db)).find((item) => item.id === id);
  if (!row) return { kind: "missing" };
  try {
    const { originalChosen, ...stored } = row.photo;
    const photo: PreparedPhoto = {
      ...stored,
      originalUri: await garmentMedia.resolve(row.originalPath),
      cutoutUri: await garmentMedia.resolve(row.cutoutPath),
      originalPath: row.originalPath,
      cutoutPath: row.cutoutPath,
    };
    const rendered =
      row.step === "info" || row.step === "fit"
        ? await garmentMedia.render(photo, row.edits)
        : null;
    if (draft) clearDraft();
    draft = {
      id: row.id,
      method: row.method,
      step: row.step,
      photo,
      edits: row.edits,
      rendered,
      form: row.form,
      originalChosen,
    };
    draftStartedAt = systemClock.now();
    return { kind: "ready", trail: draftStepTrail(row.step, photo.hadPerson) };
  } catch {
    await removeStoredDraft(id).catch(() => undefined);
    return { kind: "missing" };
  }
}

export const garmentEditable = garmentMedia.editable;

/** 기기에 남은 초안 행과 초안 폴더를 모두 지운다 */
function discardAllStoredDrafts(): Promise<void> {
  if (!garmentMedia.keepsDrafts) return Promise.resolve();
  return runDraftWork(async () => {
    const { db } = await getDeviceDb();
    const ids = new Set(await listGarmentDraftIds(db));
    for (const id of (await garmentMedia.listFolders()).draftIds) ids.add(id);
    for (const id of ids) {
      await deleteGarmentDraft(db, id);
      await garmentMedia.removeDraft(id);
    }
  });
}

export type StartResult =
  { kind: "ready"; draft: GarmentDraft } | Exclude<PickedPhoto, { kind: "picked" }>;

/** 「사진 찍기」, 「앨범에서 고르기」: 사진을 고르고 누끼를 만들어 손보기 초안을 연다. */
export async function startGarmentDraft(method: GarmentMethod): Promise<StartResult> {
  const picked = await pickPhoto(method);
  if (picked.kind !== "picked") return picked;
  clearDraft();
  // 새 사진을 고르면 앱을 끄기 전에 손보던 옷도 버린다. 손보던 옷은 한 벌만 둔다.
  await discardAllStoredDrafts();
  // 초안 ID 를 먼저 정한다. 아이폰은 이 ID 의 초안 폴더에 원본과 누끼를 쓴다.
  const id = uuidGenerator.next();
  const photo = await garmentMedia.prepare(picked.uri, id);
  draft = {
    id,
    method,
    step: photo.hadPerson ? "crop" : "cutout",
    photo,
    edits: NO_EDITS,
    rendered: null,
    form: null,
    originalChosen: false,
  };
  draftStartedAt = systemClock.now();
  writeDraft();
  return { kind: "ready", draft };
}

/** 「배경을 지우지 못했어요」 의 「다시 시도」: 같은 사진으로 누끼를 다시 만든다. 지웠으면 true. */
export async function retryDraftCutout(): Promise<boolean> {
  const current = draft;
  if (!current) return false;
  const photo = await garmentMedia.prepare(current.photo.originalUri, current.id);
  draft = { ...current, photo, edits: NO_EDITS, rendered: null, originalChosen: false };
  writeDraft();
  return photo.cutoutSource !== "none";
}

/** 화면이 다 쓴 미리보기 주소를 놓아준다. */
export function releaseDraftImage(uri: string): void {
  garmentMedia.release(uri);
}

export function renderDraftPreview(photo: PreparedPhoto, edits: GarmentEdits) {
  return garmentMedia.renderPreview(photo, edits);
}

export function renderDraft(photo: PreparedPhoto, edits: GarmentEdits) {
  return garmentMedia.render(photo, edits);
}

/**
 * 마지막 담기 단추. 그림을 옷 폴더에 쓰고 옷 행과 넣은 길 행을 한 트랜잭션에 넣는다.
 * 옷 ID 는 사진을 고를 때 정해져 있어 연타해도 옷은 한 벌이다.
 */
export async function saveDraft(): Promise<{ id: string; closet: ClosetKey; name: string }> {
  const current = draft;
  if (!current?.rendered || !current.form)
    throw new Error("추가할 옷 정보가 없어요. 사진을 다시 골라 주세요");
  const { form, rendered } = current;
  const name = normalizeGarmentName(form.name, defaultGarmentName(form.color, form.category));
  // 담는 동안 걸린 초안 쓰기를 먼저 마친다. 담은 뒤 그 쓰기가 지운 초안 행을 되살리지 않게 하려고서다.
  savingDraftId = current.id;
  await draftWork;
  const files = await garmentMedia
    .store(current.id, current.photo, rendered)
    .catch((error: unknown) => {
      savingDraftId = null;
      throw error;
    });
  const { db } = await getDeviceDb();
  const maskEdited = current.edits.strokes.some((stroke) => stroke.mode !== "cover");
  // 기록을 넣지 못하면 먼저 쓴 그림 파일을 지운다. 같은 ID 로 이미 들어간 옷이면 넣지 않을 뿐 실패가 아니다.
  // 초안 행은 옷 행과 한 트랜잭션에서 지운다. 담은 직후 앱이 꺼져도 담은 옷이 손보던 옷으로 다시 뜨지 않는다.
  await db
    .transaction(async (tx) => {
      await insertGarment(
        tx,
        {
          ...files,
          id: current.id,
          closet: form.closet,
          category: form.category,
          color: form.color,
          name,
          brand: form.brand.trim() || null,
          seasons: form.seasons,
          priceKrw: parsePriceKrw(form.price),
          linkUrl: normalizeLinkUrl(form.link),
          sizeLabel: form.sizeLabel,
          measurements: parseMeasurements(form.measurements, form.category),
          placement: form.placement,
          accessorySpot: storedAccessorySpot(form.category, form.accessorySpot),
          method: current.method,
          hadPerson: current.photo.hadPerson,
          cutoutSource: current.photo.cutoutSource,
          maskEdited,
        },
        now(),
      );
      await deleteGarmentDraft(tx, current.id);
    })
    .catch(async (error: unknown) => {
      savingDraftId = null;
      await garmentMedia.remove(current.id);
      throw error;
    });
  closetChanged();
  if (savedDraftId !== current.id) {
    savedDraftId = current.id;
    const seconds = draftStartedAt
      ? secondsBetween(draftStartedAt, systemClock.now(), ADD_SECONDS_MAX)
      : 0;
    recordUsage({ name: "garment_added", props: { closet: form.closet, seconds } });
  }
  return { id: current.id, closet: form.closet, name };
}
