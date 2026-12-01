import type { UploadFormat } from "./upload-check.ts";

/** 꾸민 트윈 정면 사진 한 장의 크기 상한. 폭 900 JPEG(품질 90)가 넉넉히 들어간다. */
export const TWIN_REFERENCE_MAX_BYTES = 2 * 1024 * 1024;

/** 한 사용자가 한국 날짜 하루에 새로 받는 트윈 사진 판 수. 같은 꾸민 값을 다시 올리는 것은 세지 않는다. */
export const TWIN_REFERENCES_PER_DAY = 20;

/** 프리셋 기본 사진의 판 번호. 사용자 판은 2 부터다. */
export const PRESET_TWIN_VERSION = 1;

/** 판 0022 의 `preset_key` CHECK 와 같은 여섯. 앱의 `PRESET_TWIN_KEYS` 와 같은 순서다. */
export const TWIN_PRESETS = ["yuna", "harin", "serin", "moa", "lulu", "noel"] as const;
export type TwinPreset = (typeof TWIN_PRESETS)[number];

export const isTwinPreset = (value: string): value is TwinPreset =>
  (TWIN_PRESETS as readonly string[]).includes(value);

/** 꾸민 값의 해시(앱이 만든 sha256 16진수 64자리). */
export const PARAMS_HASH = /^[0-9a-f]{64}$/;

/** 프리셋 기본 사진 키. 운영자가 `seed-preset-twins` 명령으로 넣는다. */
export const presetTwinKey = (preset: TwinPreset) => `preset/${preset}/${PRESET_TWIN_VERSION}.jpg`;

/** 사용자가 꾸민 정면 사진 키. `u/` 아래라 계정 삭제의 접두어 삭제가 함께 지운다. */
export const twinReferenceKey = (
  userId: string,
  preset: TwinPreset,
  sha256: string,
  format: UploadFormat,
) => `u/${userId}/twin/${preset}/${sha256}.${format.extension}`;
