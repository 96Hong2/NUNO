import type { Outfit } from "@nuno/outfit";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import type { CatalogItem } from "./coordi-catalog";
import { drawStagePreview } from "./stage-preview-drawing";

/** 무대에서 입힌 모습(JPEG 바이트). 아이폰은 Skia 가 설치 파일에 들어 있어 바로 그린다. 웹은 .web.tsx 다. */
export function renderStagePreview(
  twinKey: PresetTwinKey,
  params: TwinParams,
  outfit: Outfit,
  catalog: ReadonlyMap<string, CatalogItem>,
  options?: { cutouts?: boolean },
): Promise<Uint8Array> {
  return drawStagePreview(twinKey, params, outfit, catalog, options);
}
