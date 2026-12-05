import type { AlphaGrid } from "@nuno/wardrobe";
import { useEffect, useState } from "react";
import type { ImageSourcePropType } from "react-native";

const cache = new Map<number | string, Promise<AlphaGrid | null>>();

/** 옷 그림 소스. 화면 그림 소스이거나 그 캐시 열쇠다 */
export type AlphaSource = ImageSourcePropType | string;

/** 그림 소스의 캐시 열쇠. require 번호와 주소 글자는 그대로, { uri } 는 주소다 */
export function alphaSourceKey(source: AlphaSource): number | string | null {
  if (typeof source === "number" || typeof source === "string") return source;
  const list: readonly { uri?: string }[] = Array.isArray(source) ? source : [source];
  return list[0]?.uri ?? null;
}

/**
 * 같은 그림은 한 번만 읽는다. 읽기가 던지면(다른 출처 그림, 깨진 파일) null 로 두고 지금 상자로 그린다.
 */
export function cachedAlpha(
  key: number | string,
  read: () => Promise<AlphaGrid | null>,
): Promise<AlphaGrid | null> {
  const found = cache.get(key);
  if (found) return found;
  const reading = read().catch(() => null);
  cache.set(key, reading);
  return reading;
}

/**
 * 옷 그림 알파 격자. enabled 가 거짓이면 읽지 않고 null 이다. 읽는 중은 undefined 다.
 * read 는 플랫폼마다 다른 readGarmentAlpha 를 넘긴다.
 */
export function useAlphaGrid(
  source: AlphaSource,
  enabled: boolean,
  read: (source: AlphaSource) => Promise<AlphaGrid | null>,
): AlphaGrid | null | undefined {
  const key = enabled ? alphaSourceKey(source) : null;
  const [loaded, setLoaded] = useState<{ key: number | string; grid: AlphaGrid | null }>();
  useEffect(() => {
    if (key === null) return;
    let live = true;
    void read(key).then((grid) => {
      if (live) setLoaded({ key, grid });
    });
    return () => {
      live = false;
    };
  }, [key, read]);
  if (key === null) return null;
  return loaded?.key === key ? loaded.grid : undefined;
}
