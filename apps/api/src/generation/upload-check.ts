import { createHash } from "node:crypto";

/** 옷 사진 한 장의 크기 상한. 앱의 배경을 지운 PNG 와 긴 변 2,048 JPEG 가 넉넉히 들어간다. */
export const UPLOAD_MAX_BYTES = 8 * 1024 * 1024;

/** 한 사용자가 한국 시간 하루에 발급받는 올리기 줄 상한. */
export const UPLOADS_PER_DAY = 200;

/** 작업 하나의 입력 목록에 넣을 수 있는 올린 옷 사진 수. worker 가 한 작업에 메모리로 올리는 양을 묶는다. */
export const MAX_UPLOADS_PER_JOB = 10;

const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 입력 목록 옷의 올리기 ID 를 적힌 차례대로 소문자로, 같은 ID 는 하나로 준다.
 * 꼴이 틀린 ID 가 있거나 `MAX_UPLOADS_PER_JOB` 를 넘으면 null. 올리기가 없는 옷과 객체가 아닌 칸은 건너뛴다.
 */
export function manifestUploadIds(manifest: unknown): string[] | null {
  const items = (manifest as { items?: unknown } | null)?.items;
  const ids = new Set<string>();
  for (const item of Array.isArray(items) ? items : []) {
    if (typeof item !== "object" || item === null || !("uploadId" in item)) continue;
    const id = (item as { uploadId: unknown }).uploadId;
    if (typeof id !== "string" || !UPLOAD_ID.test(id)) return null;
    ids.add(id.toLowerCase());
  }
  return ids.size > MAX_UPLOADS_PER_JOB ? null : [...ids];
}

/**
 * 입력 목록 `stagePreview.uploadId`(앱 시험 빌드가 올린 무대 그림). 꼴이 틀렸거나 없으면 null 이다.
 * 옷 수 상한(`MAX_UPLOADS_PER_JOB`)에 세지 않는다. 가짜 공급사가 결과로 돌려준다.
 */
export function manifestStagePreviewId(manifest: unknown): string | null {
  const preview = (manifest as { stagePreview?: unknown } | null)?.stagePreview;
  if (typeof preview !== "object" || preview === null) return null;
  const id = (preview as { uploadId?: unknown }).uploadId;
  return typeof id === "string" && UPLOAD_ID.test(id) ? id.toLowerCase() : null;
}

/**
 * 공급사에 옷의 크기와 자리를 알리는 무대 그림의 올리기 ID. 앱이 옷 그림을 겹친 그림을 따로 올렸으면(`layoutUploadId`)
 * 그 그림이고, 아니면 무대 그림이다.
 */
export function manifestLayoutId(manifest: unknown): string | null {
  const preview = (manifest as { stagePreview?: unknown } | null)?.stagePreview;
  const id = (preview as { layoutUploadId?: unknown } | null | undefined)?.layoutUploadId;
  return typeof id === "string" && UPLOAD_ID.test(id)
    ? id.toLowerCase()
    : manifestStagePreviewId(manifest);
}

export type UploadFormat = { contentType: "image/png" | "image/jpeg"; extension: "png" | "jpg" };

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG 끝 조각: 길이 0, 「IEND」, CRC */
const PNG_TAIL = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

const startsWith = (bytes: Uint8Array, head: readonly number[]) =>
  bytes.length >= head.length && head.every((b, i) => bytes[i] === b);
const endsWith = (bytes: Uint8Array, tail: readonly number[]) =>
  bytes.length >= tail.length && tail.every((b, i) => bytes[bytes.length - tail.length + i] === b);

/**
 * 머리 바이트와 끝 표시로 PNG, JPEG 를 가린다. 둘 다 아니거나 끝이 잘렸으면 null.
 * 그림을 풀어 보지는 않는다. 공급사에 보낼 수 있는 꼴인지만 본다.
 */
export function uploadFormat(bytes: Uint8Array): UploadFormat | null {
  if (startsWith(bytes, PNG_HEAD) && endsWith(bytes, PNG_TAIL)) {
    return { contentType: "image/png", extension: "png" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff]) && endsWith(bytes, [0xff, 0xd9])) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  return null;
}

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 확정 때의 파일 키. 스키마 v5 「R2 비공개 버킷」 의 `job-in/<사용자 ID>/<올리기 ID>/` 아래 해시 이름이다. */
export const uploadKey = (userId: string, uploadId: string, sha256: string, format: UploadFormat) =>
  `job-in/${userId}/${uploadId}/${sha256}.${format.extension}`;
