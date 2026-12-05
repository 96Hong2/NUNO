import type { AlphaGrid } from "@nuno/wardrobe";
import { decodeGarmentAlpha } from "./garment-alpha-reader";
import { alphaSourceKey, cachedAlpha, useAlphaGrid, type AlphaSource } from "./garment-alpha-cache";

/** 옷 그림 알파 격자. 그림마다 한 번만 읽는다. 읽지 못하면 null 이다. 아이폰은 Skia 가 설치 파일에 들어 있다 */
export function readGarmentAlpha(source: AlphaSource): Promise<AlphaGrid | null> {
  const key = alphaSourceKey(source);
  if (key === null) return Promise.resolve(null);
  return cachedAlpha(key, () => decodeGarmentAlpha(key));
}

/** 무대 옷 그림의 알파 격자. enabled 가 거짓이면 읽지 않고 null, 읽는 중은 undefined 다 */
export function useGarmentAlpha(source: AlphaSource, enabled: boolean): AlphaGrid | null | undefined {
  return useAlphaGrid(source, enabled, readGarmentAlpha);
}
