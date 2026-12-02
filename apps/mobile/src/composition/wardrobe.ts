import {
  CLOSET_SLOT_LIMIT,
  closetHasRoom,
  countCloset,
  defaultGarmentName,
  deleteGarment,
  forgetStoredOriginal,
  insertGarment,
  listCloset,
  listRecentGarments,
  listStoredOriginals,
  moveGarments,
  NO_EDITS,
  normalizeGarmentName,
  normalizeLinkUrl,
  parseMeasurements,
  parsePriceKrw,
  readGarment,
  searchGarments,
  setFavorite,
  similarGarments,
  updateGarmentFit,
  type ClosetCounts,
  type ClosetKey,
  type Garment,
  type GarmentCategory,
  type GarmentColor,
  type GarmentEdits,
  type GarmentFit,
  type GarmentMethod,
  type Placement,
  type PreparedPhoto,
  type RenderedGarment,
  type Season,
  type SimilarCandidate,
  type SizeLabel,
} from "@nuno/wardrobe";
import {
  isSampleGarmentKey,
  removeGarmentFromOutfits,
  SAMPLE_GARMENTS,
  type SampleGarmentKey,
} from "@nuno/outfit";
import { abandonedStep, ADD_SECONDS_MAX, secondsBetween } from "@nuno/usage";
import { apiRequest, hasApiServer } from "../adapters/api-client";
import { copyText } from "../adapters/clipboard";
import { garmentMedia } from "../adapters/garment-media";
import { pickPhoto, type PickedPhoto } from "../adapters/photo-picker";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { onAccountChange, sessionToken } from "./account";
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
 * 원본 사진을 옷 폴더에 쓰던 앱이 남긴 원본 파일을 지운다. 앱을 켤 때 한 번 부른다.
 * 지금 앱은 배경을 지운 뒤 원본을 남기지 않는다(「사진 보관 안내」).
 */
export function removeLeftoverOriginals(): Promise<void> {
  originalsSwept ??= (async () => {
    const { db } = await getDeviceDb();
    for (const { id, originalPath } of await listStoredOriginals(db)) {
      await garmentMedia.removeFile(originalPath);
      await forgetStoredOriginal(db, id);
    }
  })().catch(() => {
    originalsSwept = undefined;
  });
  return originalsSwept;
}

// ── 옷 넣기 네 단계 ─────────────────────────────────────────────

/** 손보기 중인 옷. 사진을 고를 때 만들고, 담거나 나가면 비운다. 앱을 다시 열면 남지 않는다. */
export interface GarmentDraft {
  id: string;
  method: GarmentMethod;
  photo: PreparedPhoto;
  edits: GarmentEdits;
  /** 「다음」 으로 넘길 때 구운 누끼 */
  rendered: RenderedGarment | null;
  /** 3 / 4, 4 / 4 에 적은 값. 앞 화면에 갔다 와도 남는다. */
  form: DraftForm | null;
}

/** 「어떤 옷인가요?」 와 「트윈에 맞춰 보세요」 입력 칸. 글자 칸은 적은 그대로 둔다. */
export interface DraftForm {
  category: GarmentCategory;
  color: GarmentColor;
  seasons: Season[];
  name: string;
  /** 사용자가 이름을 고쳤으면 true. 그 전까지는 색과 종류를 바꾸면 이름이 따라 바뀐다. */
  nameEdited: boolean;
  closet: ClosetKey;
  brand: string;
  price: string;
  link: string;
  sizeLabel: SizeLabel | null;
  measurements: Record<string, string>;
  placement: Placement;
}

let draft: GarmentDraft | null = null;
/** 사진을 고른 시각. 「옷 추가 완료」 의 걸린 초를 센다 */
let draftStartedAt: Date | null = null;
/** 담기를 마친 초안 ID. 이 초안을 비울 때는 「옷 추가 중단」 을 적지 않는다 */
let savedDraftId: string | null = null;

export function currentDraft(): GarmentDraft | null {
  return draft;
}

export function updateDraft(patch: Partial<Omit<GarmentDraft, "id" | "method" | "photo">>): void {
  if (!draft) return;
  // 구운 그림을 바꾸거나 비우면 앞 그림 주소를 놓는다.
  const old = draft.rendered?.cutoutUri;
  if ("rendered" in patch && old && old !== patch.rendered?.cutoutUri) garmentMedia.release(old);
  draft = { ...draft, ...patch };
}

/** 담거나 나가면 초안과 그 그림 주소를 놓아주고, 고른 원본 사진 사본을 지운다. */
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
    garmentMedia.discardOriginal(draft.photo);
    garmentMedia.release(draft.photo.originalUri);
    garmentMedia.release(draft.photo.cutoutUri);
    if (draft.rendered) garmentMedia.release(draft.rendered.cutoutUri);
  }
  draft = null;
}

export const garmentEditable = garmentMedia.editable;

export type StartResult =
  { kind: "ready"; draft: GarmentDraft } | Exclude<PickedPhoto, { kind: "picked" }>;

/** 「사진 찍기」, 「앨범에서 고르기」: 사진을 고르고 누끼를 만들어 손보기 초안을 연다. */
export async function startGarmentDraft(method: GarmentMethod): Promise<StartResult> {
  const picked = await pickPhoto(method);
  if (picked.kind !== "picked") return picked;
  clearDraft();
  // 초안 ID 를 먼저 정한다. 아이폰은 이 ID 의 초안 폴더에 원본과 누끼를 쓴다.
  const id = uuidGenerator.next();
  const photo = await garmentMedia.prepare(picked.uri, id);
  draft = { id, method, photo, edits: NO_EDITS, rendered: null, form: null };
  draftStartedAt = systemClock.now();
  return { kind: "ready", draft };
}

/** 「배경을 지우지 못했어요」 의 「다시 시도」: 같은 사진으로 누끼를 다시 만든다. 지웠으면 true. */
export async function retryDraftCutout(): Promise<boolean> {
  const current = draft;
  if (!current) return false;
  const photo = await garmentMedia.prepare(current.photo.originalUri, current.id);
  draft = { ...current, photo, edits: NO_EDITS, rendered: null };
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
  const files = await garmentMedia.store(current.id, current.photo, rendered);
  const { db } = await getDeviceDb();
  const maskEdited = current.edits.strokes.some((stroke) => stroke.mode !== "cover");
  // 기록을 넣지 못하면 먼저 쓴 그림 파일을 지운다. 같은 ID 로 이미 들어간 옷이면 넣지 않을 뿐 실패가 아니다.
  await db
    .transaction((tx) =>
      insertGarment(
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
          method: current.method,
          hadPerson: current.photo.hadPerson,
          cutoutSource: current.photo.cutoutSource,
          maskEdited,
        },
        now(),
      ),
    )
    .catch(async (error: unknown) => {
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
