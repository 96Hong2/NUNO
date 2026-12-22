// 실제 생성 공급사 목록. 모델과 지시문마다 한 줄이고, 공급사 설정 줄(provider_configs)의 (공급사, 모델)이 이 목록의 한 줄과 같다.
// 같은 공급사 줄 가운데 첫 줄이 그 공급사의 기본 모델이다. 운영에서 켤 설정 줄도 이 줄로 넣는다.
// 값의 근거는 docs/plans/plan_T6.md 「실제 공급사 연결」 절이다.
// 옛 모델 줄은 지우지 않는다. 지우면 그 설정 줄로 받은 작업이 공급사 오류로 끝난다.

import { MAX_UPLOADS_PER_JOB } from "./upload-check.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type RealProviderId = "seedream" | "openai" | "fashn" | "gemini";

export interface ProviderCatalogEntry {
  provider: RealProviderId;
  /** 설정 「생성 공급사」 시트에 보이는 이름 */
  label: string;
  model: string;
  /** 공급사에 보내는 모델 이름. `model` 과 다를 때만 둔다(같은 모델을 다른 지시문으로 부르는 줄) */
  apiModel?: string;
  /** 무대 그림을 마지막 그림으로 함께 보내고 `try-on-layout-prompt.ts` 지시문을 쓰는 줄 */
  layoutPrompt?: boolean;
  modelVersion: string;
  /** 공급사가 자료를 처리하는 나라. 공급사 설정 줄의 `country` 다 */
  country: string;
  /** 한 번 부르기의 예약 원가(달러). 공급사 설정 줄의 `price_usd` 이고 하루 예산에서 먼저 뗀다 */
  priceUsd: number;
  /** 어댑터가 청구액으로 적는 성공 한 번의 값(달러). FASHN 만 옷 한 벌 값이라 예약 원가와 다르다 */
  chargeUsd: number;
  /** 키를 읽는 환경 변수 */
  keyEnv: string;
  /** 출시 설정에서 쓸 수 있는지. Gemini 는 18세 미만 이용을 약관이 막아 개발 시험에만 쓴다 */
  releaseAllowed: boolean;
}

export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  {
    provider: "seedream",
    label: "BytePlus Seedream",
    model: "dola-seedream-5-5-261028",
    modelVersion: "261028",
    country: "말레이시아",
    priceUsd: 0.045,
    chargeUsd: 0.045,
    keyEnv: "ARK_API_KEY",
    releaseAllowed: true,
  },
  {
    provider: "openai",
    label: "OpenAI GPT-Image 2.5",
    model: "gpt-image-2.5-sunburst",
    modelVersion: "2.5",
    country: "미국",
    // 실제 생성 168장(2026-12-10) 평균 약 0.04, 최대 0.052 달러를 덮는 값
    priceUsd: 0.06,
    chargeUsd: 0.06,
    keyEnv: "OPENAI_API_KEY",
    releaseAllowed: true,
  },
  {
    provider: "openai",
    label: "OpenAI GPT-Image 2.5 무대 그림 함께",
    model: "gpt-image-2.5-sunburst+layout",
    apiModel: "gpt-image-2.5-sunburst",
    layoutPrompt: true,
    modelVersion: "2.5",
    country: "미국",
    // 실제 생성(2026-12-13) 평균 약 0.055, 최대 0.058 달러를 덮는 값
    priceUsd: 0.07,
    chargeUsd: 0.07,
    keyEnv: "OPENAI_API_KEY",
    releaseAllowed: true,
  },
  {
    provider: "openai",
    label: "OpenAI GPT-Image 2.6",
    model: "gpt-image-2.6-sunburst",
    modelVersion: "2.6",
    country: "미국",
    priceUsd: 0.09,
    chargeUsd: 0.09,
    keyEnv: "OPENAI_API_KEY",
    releaseAllowed: true,
  },
  {
    provider: "fashn",
    label: "FASHN",
    model: "tryon-max",
    modelVersion: "fast-1k",
    country: "미국",
    // 옷 한 벌에 1크레딧(0.075달러)이다. 정산액이 예약을 넘어 하루 예산을 넘지 않게 작업 하나의 옷 수 상한만큼
    // 예약하고, 실제 청구는 입힌 벌 수로 적는다
    priceUsd: 0.075 * MAX_UPLOADS_PER_JOB,
    chargeUsd: 0.075,
    keyEnv: "FASHN_API_KEY",
    releaseAllowed: true,
  },
  {
    provider: "gemini",
    label: "Google Gemini",
    model: "gemini-3.1-flash-image",
    modelVersion: "3.1",
    country: "미국",
    priceUsd: 0.039,
    chargeUsd: 0.039,
    keyEnv: "GEMINI_API_KEY",
    releaseAllowed: false,
  },
];

/** 공급사 설정 줄의 (공급사, 모델)에 맞는 목록 줄. 목록에 없는 모델이면 null 이다. */
export function catalogEntry(provider: string, model: string): ProviderCatalogEntry | null {
  return PROVIDER_CATALOG.find((entry) => entry.provider === provider && entry.model === model) ?? null;
}

/** 그 공급사의 기본 모델 줄(같은 공급사 줄 가운데 첫 줄). 실제 공급사가 아니면 null 이다. */
export function defaultCatalogEntry(provider: string): ProviderCatalogEntry | null {
  return PROVIDER_CATALOG.find((entry) => entry.provider === provider) ?? null;
}

export function providerKey(env: Env, entry: ProviderCatalogEntry): string | null {
  const value = (env[entry.keyEnv] ?? "").trim();
  return value.length > 0 ? value : null;
}

/**
 * 고정 지시문. 첫 그림이 트윈이고 뒤 그림이 옷이다. 판 2 입력 목록은 겹침 지시문(`try-on-prompt.ts`)을 쓰고,
 * 겹침 지시문을 만들 수 없는 목록(판 1, 무대에 그리지 않는 옷이 든 코디 등)만 이 글을 쓴다.
 * 옷을 한 벌씩 받는 공급사(FASHN)는 지시문을 쓰지 않는다.
 */
export const TRY_ON_PROMPT = [
  "Image 1 is a full-body photo of a person. The other images are clothing items.",
  "Dress the person from image 1 in every clothing item from the other images.",
  "Keep the face, hair, body shape, pose and skin tone of the person exactly the same.",
  "Keep each item's color, pattern, logo and details faithful to its photo.",
  "Full body visible, plain white background, photorealistic fashion photo.",
].join(" ");
