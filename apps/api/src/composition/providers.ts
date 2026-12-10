// 실제 생성 공급사 어댑터를 키로 연다. API(공급사 목록)와 worker(작업 부르기)가 같은 판정을 쓴다.
import { createFashnProvider } from "../adapters/fashn-provider.ts";
import { createGeminiImageProvider } from "../adapters/gemini-image-provider.ts";
import { createOpenAiImageProvider } from "../adapters/openai-image-provider.ts";
import { createSeedreamProvider } from "../adapters/seedream-provider.ts";
import type { GenerationProvider } from "../generation/provider.ts";
import {
  catalogEntry,
  PROVIDER_CATALOG,
  providerKey,
  type ProviderCatalogEntry,
  type RealProviderId,
} from "../generation/provider-catalog.ts";
import type { ProviderAvailability } from "../generation/provider-routes.ts";
import { isRelease } from "./release-config.ts";

type Env = Readonly<Record<string, string | undefined>>;

const FACTORIES: Record<
  RealProviderId,
  (options: { apiKey: string; model: string; priceUsd: number }) => GenerationProvider
> = {
  seedream: createSeedreamProvider,
  openai: createOpenAiImageProvider,
  fashn: createFashnProvider,
  gemini: createGeminiImageProvider,
};

/** 이 서버에서 쓸 수 있는지. 키가 없거나, 출시 설정에서 막은 공급사(Gemini)면 쓸 수 없다. */
export function providerAvailability(env: Env, entry: ProviderCatalogEntry): ProviderAvailability {
  if (isRelease(env) && !entry.releaseAllowed) return "release_blocked";
  return providerKey(env, entry) ? "ready" : "key_missing";
}

/** 공급사 설정 줄의 (공급사, 모델)로 실제 어댑터를 연다. 목록에 없는 모델이거나 쓸 수 없으면 null 이다. */
export function openRealProvider(env: Env, provider: string, model: string): GenerationProvider | null {
  const entry = catalogEntry(provider, model);
  if (!entry || providerAvailability(env, entry) !== "ready") return null;
  return FACTORIES[entry.provider]({
    apiKey: providerKey(env, entry) ?? "",
    model: entry.model,
    priceUsd: entry.chargeUsd,
  });
}

/** 출시 설정에서 쓸 수 있는 실제 공급사가 하나라도 있는지. worker 의 출시 판정이 읽는다. */
export function hasReleaseProvider(env: Env): boolean {
  return PROVIDER_CATALOG.some(
    (entry) => entry.releaseAllowed && providerKey(env, entry) !== null,
  );
}

export function availabilityMap(env: Env): Record<string, ProviderAvailability> {
  return Object.fromEntries(
    PROVIDER_CATALOG.map((entry) => [entry.provider, providerAvailability(env, entry)]),
  );
}
