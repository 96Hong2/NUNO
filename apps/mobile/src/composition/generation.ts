import {
  attachGenerationJob,
  buildManifest,
  CONSENT_TEXT_VERSION,
  createTwinReferenceGate,
  deleteGenerationRequest,
  deleteGenerationRequestByJob,
  findUnansweredRequest,
  garmentIdOf,
  insertGenerationRequest,
  latestUnsavedJobId,
  isFinishedStatus,
  listWatchedRequests,
  markGenerationLeft,
  markGenerationSeen,
  mayHaveBeenAccepted,
  nextAfterRejection,
  outfitKeyOf,
  readGenerationRequestByJob,
  resultFeedbackNote,
  resultFeedbackRoute,
  UNANSWERED_NOTICE,
  updateGenerationStatus,
  type GenerationManifest,
  type ManifestGarment,
  type PaymentKind,
  type ResultFeedbackChoice,
  type SubmitNext,
  type TwinReferenceCall,
  type TwinReferenceLatest,
} from "@nuno/generation";
import type { SqlExecutor } from "@nuno/device-db";
import { isSampleGarmentKey, type Outfit, type SampleGarmentKey } from "@nuno/outfit";
import {
  currentTwinParams,
  isDefaultTwinParams,
  isDefaultTwinPhoto,
  isPresetTwinKey,
  twinPhotoSource,
  type PresetTwinKey,
  type TwinParams,
} from "@nuno/twin";
import { listGarmentsWithPerson, readGarment } from "@nuno/wardrobe";
import { apiRequest, type ApiResult } from "../adapters/api-client";
import { assetFileUri } from "../adapters/asset-file";
import { garmentMedia } from "../adapters/garment-media";
import { sha256Hex } from "../adapters/sha256";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { renderTwinFront } from "../ui/twin-front-render";
import { renderStagePreview } from "../ui/stage-preview-render";
import { lookPhotoOf, type CatalogItem } from "../ui/coordi-catalog";
import { SAMPLE_GARMENT_IMAGES } from "../ui/sample-assets";
import { canDevSignIn, canUploadTwinReference, forgetSession, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { recordTryOnRequested } from "./usage";

// 「이대로 입히기」: 접수, 작업 조회, 결과 저장과 「나가기」, 작업 감시.
// 요청 ID 는 보내기 전에 기기 표 generation_requests 에 적어, 응답 전에 앱이 꺼져도 같은 ID 로 다시 묻는다.
// 접수를 새로 보낼 때마다 무대의 옷 그림(내 옷, 기본 제공 옷)을 올리고 입력 목록에 올리기 ID 와 서버가 받은 해시를 적는다.
// 꾸민 트윈은 옷보다 먼저 정면 사진의 서버 판 번호를 정해 입력 목록 twin.version 에 적는다.

/** 결과 화면에 보이고 룩북에 남길 입은 옷 */
export type WornGarment = Pick<ManifestGarment, "id" | "name" | "category" | "closet" | "wear">;

export interface JobView {
  jobId: string;
  status: string;
  paymentKind: PaymentKind;
  failureCode: string | null;
  /** 「신고하기」 가 대상으로 보내는 결과 ID. 결과를 볼 수 없으면 null 이다 */
  resultId: string | null;
  result: { url: string; expiresAt: string } | null;
  refund: { kind: PaymentKind; amount: number } | null;
  /** 접수 때 고른 공급사 이름과 화면 이름. 시험 빌드의 완성 룩 화면이 작게 보인다 */
  provider?: string | null;
  providerLabel?: string | null;
  /** 「모든 룩」 에 저장한 룩 ID. 저장하지 않았으면 null 이다. 이 칸이 없는 옛 서버에서는 아래 셋이 비어 있다 */
  savedLookId?: string | null;
  /** 접수 때 고른 트윈과 입은 옷. 저장했거나 로그아웃해 기기 줄이 없을 때 이것으로 보인다 */
  twinPreset?: string | null;
  wornItems?: WornGarment[];
}

interface SubmitResponse {
  jobId: string;
  status: string;
}

export type SubmitOutcome =
  { kind: "job"; jobId: string } | { kind: "hadPerson" } | { kind: "rejected"; next: SubmitNext };

const now = () => systemClock.now().toISOString();

/** 이 세션에서 접수 응답을 기다리는 요청. 작업 감시가 이 요청을 따로 묻지 않는다. */
const inFlight = new Set<string>();

async function byRequest(token: string, requestId: string): Promise<ApiResult<JobView>> {
  return apiRequest<JobView>(`/v1/generation-jobs/by-request/${encodeURIComponent(requestId)}`, {
    token,
  });
}

async function post(
  token: string,
  requestId: string,
  manifest: GenerationManifest,
  payWith: PaymentKind,
): Promise<ApiResult<SubmitResponse>> {
  return apiRequest<SubmitResponse>("/v1/generation-jobs", {
    method: "POST",
    token,
    body: { requestId, manifest, consentVersion: CONSENT_TEXT_VERSION, payWith },
  });
}

interface IssuedUpload {
  uploadId: string;
  maxBytes: number;
}

interface ConfirmedUpload {
  uploadId: string;
  sha256: string;
}

type Uploaded =
  { ok: true; items: ManifestGarment[] } | { ok: false; status: number; error: string };

/** 무대 옷 키가 기본 제공 옷(`s:<견본 키>`)이면 그 견본 키, 아니면 null */
function sampleKeyOf(item: Pick<ManifestGarment, "id">): SampleGarmentKey | null {
  const key = item.id.startsWith("s:") ? item.id.slice(2) : "";
  return isSampleGarmentKey(key) ? key : null;
}

/** 올릴 옷 그림 바이트. 내 옷은 저장한 그림, 기본 제공 옷은 설치 파일 그림이다. 둘 다 아니면 null */
async function garmentBytes(
  db: SqlExecutor,
  item: ManifestGarment,
): Promise<Uint8Array<ArrayBuffer> | "missing" | null> {
  const garmentId = garmentIdOf(item);
  if (garmentId) {
    const garment = await readGarment(db, garmentId);
    return garment ? garmentMedia.readForUpload(garment.cutoutPath) : "missing";
  }
  const sampleKey = sampleKeyOf(item);
  if (!sampleKey) return null;
  return garmentMedia.readImageForUpload(await assetFileUri(SAMPLE_GARMENT_IMAGES[sampleKey]));
}

/**
 * 무대 옷 그림을 한 벌씩 발급받아 올린다. 기본 제공 옷도 내 옷과 같은 올리기로 보내, 공급사가 옷 그림을 받는다.
 * 한 벌이라도 못 올리면 그 응답의 상태와 오류 코드를 준다.
 */
async function uploadGarments(
  db: SqlExecutor,
  token: string,
  items: readonly ManifestGarment[],
): Promise<Uploaded> {
  const uploaded: ManifestGarment[] = [];
  for (const item of items) {
    const bytes = await garmentBytes(db, item);
    if (bytes === "missing") return { ok: false, status: 0, error: "garment_missing" };
    if (!bytes) {
      uploaded.push({ ...item });
      continue;
    }
    const put = await uploadBytes(token, bytes);
    if (!put.ok) return put;
    uploaded.push({ ...item, uploadId: put.data.uploadId, imageHash: put.data.sha256 });
  }
  return { ok: true, items: uploaded };
}

/** 그림 한 장을 올리기 줄로 발급받아 올린다 */
async function uploadBytes(
  token: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<{ ok: true; data: ConfirmedUpload } | { ok: false; status: number; error: string }> {
  const issued = await apiRequest<IssuedUpload>("/v1/uploads", { method: "POST", token });
  if (!issued.ok) return issued;
  // 상한을 넘는 그림은 보내지 않는다. 서버도 413 으로 막는다.
  if (bytes.length > issued.data.maxBytes) {
    return { ok: false, status: 413, error: "upload_too_large" };
  }
  return apiRequest<ConfirmedUpload>(`/v1/uploads/${encodeURIComponent(issued.data.uploadId)}`, {
    method: "PUT",
    token,
    bytes,
  });
}

/** 접수 때의 무대: 무대 코디와 옷 그림 목록. 시험 빌드가 입힌 모습을 그려 함께 올릴 때 쓴다 */
export interface StageSnapshot {
  outfit: Outfit;
  catalog: ReadonlyMap<string, CatalogItem>;
}

/**
 * 시험 빌드(웹 개발 빌드, EXPO_PUBLIC_DEV_SIGN_IN=1 기기 빌드)에서만 무대에서 입힌 모습을 그려 올린다.
 * 개발 서버 가짜 공급사가 이 그림을 결과로 돌려줘, 결과가 입힌 트윈과 옷으로 보인다.
 * 실제 공급사는 「무대 그림 함께」 줄만 이 그림을 받는다. 그 줄은 옷 그림을 겹친 모습이 필요해,
 * 추천 코디 그대로라 착장 사진을 올릴 때는 옷 그림을 겹친 그림을 한 장 더 올린다.
 * 그리기나 올리기에 실패해도 접수는 막지 않는다(가짜 공급사는 트윈 사진을 돌려준다).
 */
async function uploadStagePreview(
  token: string,
  twinKey: PresetTwinKey,
  params: TwinParams,
  stage: StageSnapshot | undefined,
): Promise<{ ref: NonNullable<GenerationManifest["stagePreview"]>; bytes: Uint8Array } | null> {
  if (!stage || !canDevSignIn()) return null;
  try {
    const bytes = await renderStagePreview(twinKey, params, stage.outfit, stage.catalog);
    const put = await uploadBytes(token, new Uint8Array(bytes));
    if (!put.ok) return null;
    const ref: NonNullable<GenerationManifest["stagePreview"]> = {
      uploadId: put.data.uploadId,
      imageHash: put.data.sha256,
    };
    if (isDefaultTwinParams(params) && lookPhotoOf(twinKey, stage.outfit)) {
      const layoutId = await uploadLayout(token, twinKey, params, stage);
      if (layoutId) ref.layoutUploadId = layoutId;
    }
    return { ref, bytes };
  } catch {
    return null;
  }
}

/** 추천 코디를 옷 그림으로 겹쳐 그려 올린다. 실패하면 null 이고 착장 사진만 남는다 */
async function uploadLayout(
  token: string,
  twinKey: PresetTwinKey,
  params: TwinParams,
  stage: StageSnapshot,
): Promise<string | null> {
  try {
    const bytes = await renderStagePreview(twinKey, params, stage.outfit, stage.catalog, {
      cutouts: true,
    });
    const put = await uploadBytes(token, new Uint8Array(bytes));
    return put.ok ? put.data.uploadId : null;
  } catch {
    return null;
  }
}

/** 접수할 때의 트윈 꾸밈 값과, 시험 빌드면 함께 올린 무대 그림. 만드는 중 화면이 그때 모습을 그린다 */
export interface SubmittedStage {
  params: TwinParams | null;
  /** 무대 그림 JPEG 의 data URI. 시험 빌드가 아니거나 그리지 못했으면 null */
  previewUri: string | null;
}

/** 이 실행에서 접수한 작업의 접수 때 모습. 앱을 다시 켜면 비고, 만드는 중 화면은 지금 꾸밈 값으로 그린다 */
const submittedStages = new Map<string, SubmittedStage>();

export function submittedStageOf(jobId: string): SubmittedStage | null {
  return submittedStages.get(jobId) ?? null;
}

function jpegDataUri(bytes: Uint8Array): string {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return `data:image/jpeg;base64,${btoa(text)}`;
}

function asCall<T>(result: ApiResult<T>): TwinReferenceCall<T> {
  return result.ok ? { ok: true, data: result.data } : result;
}

const twinReferences = createTwinReferenceGate<TwinParams>({
  uploadEnabled: canUploadTwinReference,
  isDefaultPhoto: isDefaultTwinPhoto,
  photoSource: twinPhotoSource,
  sha256: sha256Hex,
  latest: async (token, twinKey) =>
    asCall(
      await apiRequest<TwinReferenceLatest>(
        `/v1/twin-references/${encodeURIComponent(twinKey)}/latest`,
        { token },
      ),
    ),
  render: (twinKey, params) => renderTwinFront(twinKey as PresetTwinKey, params),
  upload: async (token, twinKey, paramsHash, photo) =>
    asCall(
      await apiRequest<{ version: number }>(
        `/v1/twin-references/${encodeURIComponent(twinKey)}?paramsHash=${paramsHash}`,
        { method: "PUT", token, bytes: new Uint8Array(photo) },
      ),
    ),
});

/** 프리셋 기본 사진의 판 번호. buildManifest 에 판을 주지 않으면 이 판이다 */
const TWIN_BASIC_VERSION = 1;

/** 그 트윈의 저장한 꾸민 값으로 서버 판 번호를 정한다. 기본 트윈이 아닌 키는 판 1 이다 */
async function ensureTwinReference(db: SqlExecutor, token: string, twinKey: string) {
  if (!isPresetTwinKey(twinKey)) return { ok: true, version: TWIN_BASIC_VERSION } as const;
  return twinReferences.ensure(token, twinKey, await currentTwinParams(db, twinKey));
}

/**
 * 「트윈 꾸미기」 와 체형 편집의 「저장」 뒤에 부른다. 가입했으면 바로 정면 사진을 올리고, 기다리지 않는다.
 * 실패해도 알리지 않는다. 다음 접수가 같은 함수로 다시 확인한다.
 */
export function uploadTwinReferenceAfterSave(twinKey: PresetTwinKey): void {
  void (async () => {
    const token = await sessionToken();
    if (!token) return;
    const { db } = await getDeviceDb();
    await ensureTwinReference(db, token, twinKey);
  })().catch(() => undefined);
}

type Prepared = { ok: true; manifest: GenerationManifest } | { ok: false; outcome: SubmitOutcome };

/**
 * 접수 본문을 만든다. 올리기는 접수 전이라 실패해도 서버에 작업이 없다(mayHaveBeenAccepted 를 쓰지 않는다).
 * 그림 읽기나 다시 굽기에서 난 예외도 알림으로 바꿔, 시트가 반응 없이 남지 않게 한다.
 */
async function prepareManifest(
  db: SqlExecutor,
  token: string,
  twinKey: string,
  items: readonly ManifestGarment[],
  stage: StageSnapshot | undefined,
  submitted: SubmittedStage,
): Promise<Prepared> {
  const twin = await ensureTwinReference(db, token, twinKey);
  if (!twin.ok) {
    if (twin.error === "unauthorized") await forgetSession();
    return { ok: false, outcome: { kind: "rejected", next: nextAfterRejection(twin.error) } };
  }
  let uploaded: Uploaded;
  try {
    uploaded = await uploadGarments(db, token, items);
  } catch {
    uploaded = { ok: false, status: 0, error: "upload_failed" };
  }
  if (uploaded.ok) {
    const manifest = buildManifest(twinKey, uploaded.items, twin.version);
    if (!isPresetTwinKey(twinKey)) return { ok: true, manifest };
    const params = await currentTwinParams(db, twinKey);
    const preview = await uploadStagePreview(token, twinKey, params, stage);
    submitted.params = params;
    submitted.previewUri = preview ? jpegDataUri(preview.bytes) : null;
    return { ok: true, manifest: preview ? { ...manifest, stagePreview: preview.ref } : manifest };
  }
  if (uploaded.status === 401) {
    await forgetSession();
    return { ok: false, outcome: { kind: "rejected", next: nextAfterRejection("unauthorized") } };
  }
  return { ok: false, outcome: { kind: "rejected", next: nextAfterRejection(uploaded.error) } };
}

/** 무대에 사람이 함께 찍힌 사진으로 넣은 옷이 있는지. 그런 옷은 완성 룩으로 보내지 않는다 */
export async function hasPersonPhoto(items: readonly ManifestGarment[]): Promise<boolean> {
  const garmentIds = items.map(garmentIdOf).filter((id): id is string => id !== null);
  if (garmentIds.length === 0) return false;
  const { db } = await getDeviceDb();
  return (await listGarmentsWithPerson(db, garmentIds)).length > 0;
}

/**
 * 「무료로 만들기」(payWith trial), 「4골드 사용」(payWith gold): 지금 무대 코디로 완성 룩을 접수한다.
 * 사람이 함께 찍힌 옷이 있으면 보내지 않는다. 거절되면 domain 이 고른 다음 화면을 돌려준다.
 */
export async function submitGeneration(
  twinKey: string,
  items: readonly ManifestGarment[],
  payWith: PaymentKind,
  stage?: StageSnapshot,
): Promise<SubmitOutcome> {
  if (await hasPersonPhoto(items)) return { kind: "hadPerson" };
  const { db } = await getDeviceDb();

  const token = await sessionToken();
  if (!token) return { kind: "rejected", next: nextAfterRejection("unauthorized") };

  const outfitKey = outfitKeyOf(buildManifest(twinKey, items));
  const submitted: SubmittedStage = { params: null, previewUri: null };
  const prepare = () => prepareManifest(db, token, twinKey, items, stage, submitted);
  // 이 접수가 다루는 요청 ID 는 끝날 때까지 작업 감시가 건드리지 않는다(적은 줄을 지우지 않게).
  const mine: string[] = [];
  const hold = (id: string) => {
    inFlight.add(id);
    mine.push(id);
    return id;
  };
  try {
    const outcome = await sendRequest(db, token, prepare, outfitKey, payWith, hold);
    if (outcome.kind === "job" && submitted.params) submittedStages.set(outcome.jobId, submitted);
    return outcome;
  } finally {
    for (const id of mine) inFlight.delete(id);
  }
}

async function sendRequest(
  db: SqlExecutor,
  token: string,
  prepare: () => Promise<Prepared>,
  outfitKey: string,
  payWith: PaymentKind,
  hold: (id: string) => string,
): Promise<SubmitOutcome> {
  // 같은 코디로 보냈다가 응답을 받지 못한 요청이 있으면 서버가 받았는지 먼저 묻는다.
  let requestId: string | null = null;
  // 보낼 입력 목록. 앞 요청 ID 를 다시 쓸 때는 그때 보낸 목록(올리기 ID 포함)을 그대로 보낸다.
  // 같은 ID 에 다른 목록이 가면 서버가 늦게 받은 앞 요청과 다르다고 거절하고, 새 ID 로 두 번 묶인다.
  let manifest: GenerationManifest | null = null;
  const leftover = await findUnansweredRequest(db, outfitKey);
  if (leftover && !inFlight.has(leftover.requestId)) {
    hold(leftover.requestId);
    const found = await byRequest(token, leftover.requestId);
    if (found.ok) {
      await attachGenerationJob(db, leftover.requestId, found.data.jobId, found.data.status);
      recordTryOnRequested(leftover.requestId, found.data.paymentKind);
      return { kind: "job", jobId: found.data.jobId };
    }
    if (found.status !== 404) {
      // 서버가 받았는지 아직 모른다. 새 ID 로 보내면 두 번 묶일 수 있어 멈추고, 옛 줄은 작업 감시가 다시 묻는다.
      if (found.status === 401) {
        await forgetSession();
        return { kind: "rejected", next: nextAfterRejection("unauthorized") };
      }
      return { kind: "rejected", next: UNANSWERED_NOTICE };
    }
    requestId = leftover.requestId;
    manifest = leftover.manifest;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!requestId || !manifest) {
      // 새 요청이다. 옷 그림을 올린 뒤의 입력 목록으로 기기 줄을 적고 보낸다.
      const prepared = await prepare();
      if (!prepared.ok) return prepared.outcome;
      manifest = prepared.manifest;
      requestId = hold(uuidGenerator.next());
      await insertGenerationRequest(db, { requestId, outfitKey, manifest }, now());
    }
    const result = await post(token, requestId, manifest, payWith);
    if (result.ok) {
      await attachGenerationJob(db, requestId, result.data.jobId, result.data.status);
      recordTryOnRequested(requestId, payWith);
      return { kind: "job", jobId: result.data.jobId };
    }
    if (mayHaveBeenAccepted(result.status, result.error)) {
      // 닿지 못했거나 서버 오류다. 서버가 받았을 수 있어 줄을 남기고 작업 감시가 요청 ID 로 다시 묻는다.
      return { kind: "rejected", next: UNANSWERED_NOTICE };
    }
    await deleteGenerationRequest(db, requestId);
    if (result.status === 401) await forgetSession();
    // 같은 ID 에 다른 입력이 남아 있었거나(옷 이름을 고친 뒤 등), 앞 요청의 올리기가 기한을 넘겼거나,
    // 트윈 판 번호를 서버가 찾지 못했다. 새 ID 로 판 번호를 다시 정하고 그림을 다시 올려 한 번 더 보낸다.
    const retryable =
      result.error === "request_mismatch" ||
      result.error === "invalid_upload" ||
      result.error === "invalid_twin";
    if (retryable && attempt === 0) {
      requestId = null;
      manifest = null;
      continue;
    }
    return { kind: "rejected", next: nextAfterRejection(result.error) };
  }
  return { kind: "rejected", next: nextAfterRejection("request_mismatch") };
}

export type JobLoad = { kind: "ok"; job: JobView } | { kind: "missing" } | { kind: "error" };

/** 작업 상태와 결과 서명 주소. 기기 표의 상태도 함께 고친다. */
export async function loadJob(jobId: string): Promise<JobLoad> {
  const token = await sessionToken();
  if (!token) return { kind: "missing" };
  const result = await apiRequest<JobView>(`/v1/generation-jobs/${encodeURIComponent(jobId)}`, {
    token,
  });
  if (!result.ok)
    return result.status === 404 || result.status === 401 ? { kind: "missing" } : { kind: "error" };
  const { db } = await getDeviceDb();
  await updateGenerationStatus(db, jobId, result.data.status);
  return { kind: "ok", job: result.data };
}

/** 기기 요청 줄의 입은 옷과 트윈. 저장했거나 로그아웃했거나 다른 기기에서 보냈으면 빈 목록이다 */
export async function loadJobItems(
  jobId: string,
): Promise<{ twinKey: string | null; items: ManifestGarment[] }> {
  const { db } = await getDeviceDb();
  const request = await readGenerationRequestByJob(db, jobId);
  return { twinKey: request?.manifest.twin.preset ?? null, items: request?.manifest.items ?? [] };
}

const finishedListeners = new Set<() => void>();

/** 끝난 작업을 봤다고 적은 뒤 부른다. 무대가 「완성된 룩 보기」 를 다시 읽는다 */
export function onGenerationFinished(listener: () => void): () => void {
  finishedListeners.add(listener);
  return () => finishedListeners.delete(listener);
}

/** 끝난 작업을 봤다고 적는다(작업 감시가 다시 알리지 않는다). 적은 뒤 끝남 이벤트를 낸다 */
export async function markJobSeen(jobId: string): Promise<void> {
  const { db } = await getDeviceDb();
  await markGenerationSeen(db, jobId);
  for (const listener of finishedListeners) listener();
}

/**
 * 「나가기」: 서버 결과는 지우지 않는다. 저장하지 않은 결과는 서버가 30일 뒤 지운다.
 * 기기 줄은 남겨 다시 열 때 입은 옷을 보이고, 무대의 「완성된 룩 보기」 대상에서만 뺀다.
 */
export async function leaveJob(jobId: string): Promise<void> {
  const { db } = await getDeviceDb();
  await markGenerationLeft(db, jobId);
  for (const listener of finishedListeners) listener();
}

/**
 * 결과 화면 「결과가 이상해요」 시트의 「보내기」.
 * 「기타」 는 글 칸에 적은 글을 함께 보낸다.
 * 「불쾌하거나 부적절해요」 는 의견 표 대신 기존 신고 주소에 사유 `other` 로 보낸다. 이미 신고한 결과도 보낸 것으로 본다.
 * 결과가 숨겨졌거나 지워졌으면 서버는 404 다. 다시 보내도 같으므로 not_found 로 따로 돌려준다.
 */
export async function sendResultFeedback(
  resultId: string,
  choice: ResultFeedbackChoice,
  note = "",
): Promise<"sent" | "not_found" | "failed"> {
  const token = await sessionToken();
  if (!token) return "failed";
  const route = resultFeedbackRoute(choice);
  const result =
    route.kind === "report"
      ? await apiRequest("/v1/reports", {
          method: "POST",
          token,
          body: {
            targetKind: "generation_result",
            targetId: resultId,
            reason: "other",
            seenUrl: null,
          },
        })
      : await apiRequest(`/v1/results/${encodeURIComponent(resultId)}/feedback`, {
          method: "POST",
          token,
          body: { reason: route.reason, note: resultFeedbackNote(choice, note) },
        });
  if (result.ok) return "sent";
  if (result.status === 401) await forgetSession();
  if (result.status === 404) return "not_found";
  if (route.kind === "report" && result.error === "already_reported") return "sent";
  return "failed";
}

/**
 * 「룩북에 저장」: 입은 옷 이름, 분류, 칸을 함께 저장한다. 연타해도 룩은 하나다.
 * 저장한 룩 ID 를 돌려준다. 「룩북에서 보기」 가 「모든 룩」 크게 보기를 이 룩에서 연다. 못 했으면 null.
 */
export async function keepJob(
  jobId: string,
  items: readonly WornGarment[],
): Promise<string | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ lookId: string }>(
    `/v1/generation-jobs/${encodeURIComponent(jobId)}/keep`,
    {
      method: "POST",
      token,
      body: {
        // 착용 방식은 룩북에서 「트윈에 입혀 보기」 로 다시 입힐 때 옮긴다. 남에게 보이는 사본에는 빠진다.
        wornItems: items.map((item) => ({
          id: item.id,
          name: item.name,
          category: item.category,
          closet: item.closet,
          ...(item.wear ? { wear: item.wear } : {}),
        })),
      },
    },
  );
  if (!result.ok) return null;
  await forgetJob(jobId);
  return result.data.lookId;
}

/** 저장했거나 더 볼 수 없는 작업은 기기 요청 줄을 지운다. 저장 안 한 결과 찾기에서 빠진다 */
async function forgetJob(jobId: string): Promise<void> {
  const { db } = await getDeviceDb();
  await deleteGenerationRequestByJob(db, jobId);
}

/**
 * 결과를 더 볼 수 없는 작업(서버가 404 로 답했거나, 보관 기간이 지나 결과 주소가 없다)과
 * 다른 기기에서 저장했거나 저장 응답을 받지 못한 작업을 기기 요청 줄에서 지운다.
 * 지운 뒤 끝남 이벤트를 내어, 무대 단추가 「이대로 입히기」 로 돌아오게 한다.
 */
export async function dropSettledJob(jobId: string): Promise<void> {
  await forgetJob(jobId);
  for (const listener of finishedListeners) listener();
}

/** 다 만들었지만 저장도 「나가기」 도 하지 않은 결과. 무대의 「완성된 룩 보기」 가 연다 */
export async function findUnsavedJob(): Promise<string | null> {
  if (!(await sessionToken())) return null;
  const { db } = await getDeviceDb();
  return latestUnsavedJobId(db);
}

/** 아직 끝나지 않은 가장 최근 작업. 무대 「이대로 입히기」 자리가 「완성 룩 만드는 중」 이 된다 */
export async function findRunningJob(): Promise<string | null> {
  if (!(await sessionToken())) return null;
  const { db } = await getDeviceDb();
  const running = (await listWatchedRequests(db)).filter(
    (request) => request.jobId !== null && !isFinishedStatus(request.status),
  );
  return running.at(-1)?.jobId ?? null;
}

export interface FinishedJob {
  jobId: string;
  status: string;
}

/**
 * 작업 감시 한 번. 응답을 못 받은 요청은 요청 ID 로 묻고, 끝나지 않은 작업은 상태를 묻는다.
 * 끝났는데 아직 알리지 않은 작업을 돌려준다. 알릴지와 봤다는 표시는 부르는 쪽이 정한다.
 */
export async function pollWatchedJobs(): Promise<FinishedJob[]> {
  const token = await sessionToken();
  if (!token) return [];
  const { db } = await getDeviceDb();
  const finished: FinishedJob[] = [];
  for (const request of await listWatchedRequests(db)) {
    if (!request.jobId) {
      if (inFlight.has(request.requestId)) continue;
      const found = await byRequest(token, request.requestId);
      if (found.ok) {
        await attachGenerationJob(db, request.requestId, found.data.jobId, found.data.status);
        recordTryOnRequested(request.requestId, found.data.paymentKind);
      } else if (found.status === 404) {
        // 서버가 받지 못한 요청이다. 골드도 묶이지 않았다.
        await deleteGenerationRequest(db, request.requestId);
      }
      continue;
    }
    let status = request.status;
    if (!isFinishedStatus(status)) {
      const loaded = await loadJob(request.jobId);
      if (loaded.kind === "missing") {
        await deleteGenerationRequest(db, request.requestId);
        continue;
      }
      if (loaded.kind === "error") continue;
      status = loaded.job.status;
    }
    if (isFinishedStatus(status) && !request.seen) finished.push({ jobId: request.jobId, status });
  }
  return finished;
}
