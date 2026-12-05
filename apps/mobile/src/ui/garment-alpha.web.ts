import type { AlphaGrid } from "@nuno/wardrobe";
import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { alphaSourceKey, cachedAlpha, useAlphaGrid, type AlphaSource } from "./garment-alpha-cache";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";

/** 옷 그림 알파 격자. 웹은 canvaskit.wasm 을 받은 뒤 아이폰과 같은 Skia 읽기 파일을 쓴다 */
export function readGarmentAlpha(source: AlphaSource): Promise<AlphaGrid | null> {
  const key = alphaSourceKey(source);
  if (key === null) return Promise.resolve(null);
  return cachedAlpha(key, async () => {
    await LoadSkiaWeb(SKIA_WEB_OPTIONS);
    const { decodeGarmentAlpha } = await import("./garment-alpha-reader");
    return decodeGarmentAlpha(key);
  });
}

/** 무대 옷 그림의 알파 격자. enabled 가 거짓이면 읽지 않고 null, 읽는 중은 undefined 다 */
export function useGarmentAlpha(source: AlphaSource, enabled: boolean): AlphaGrid | null | undefined {
  return useAlphaGrid(source, enabled, readGarmentAlpha);
}
