import type { Outfit } from "@nuno/outfit";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import type { CatalogItem } from "./coordi-catalog";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";

/** 무대에서 입힌 모습(JPEG 바이트). canvaskit.wasm 을 받은 뒤 그리기 파일을 읽는다. */
export async function renderStagePreview(
  twinKey: PresetTwinKey,
  params: TwinParams,
  outfit: Outfit,
  catalog: ReadonlyMap<string, CatalogItem>,
  options?: { cutouts?: boolean },
): Promise<Uint8Array> {
  await LoadSkiaWeb(SKIA_WEB_OPTIONS);
  const { drawStagePreview } = await import("./stage-preview-drawing");
  return drawStagePreview(twinKey, params, outfit, catalog, options);
}
