import { describe, expect, it } from "vitest";
import { DEFAULT_TWIN_PARAMS, isDefaultTwinPhoto, twinPhotoSource } from "./twin-params";

describe("꾸민 값 해시 재료와 기본 사진 판정", () => {
  it("키만 바꾼 트윈은 기본 사진이고 해시 재료도 처음 값과 같다", () => {
    const tall = { ...DEFAULT_TWIN_PARAMS, heightCm: 180 };
    expect(isDefaultTwinPhoto(tall)).toBe(true);
    expect(twinPhotoSource("harin", tall)).toBe(twinPhotoSource("harin", DEFAULT_TWIN_PARAMS));
  });

  it("사진을 바꾸는 막대 하나만 달라도 기본이 아니고 재료가 달라진다", () => {
    const base = twinPhotoSource("harin", DEFAULT_TWIN_PARAMS);
    const changes = [
      { faceWidth: 1 },
      { eyeSize: -1 },
      { bodyPreset: "slim" as const },
      { shoulderWidth: 2 },
      { stretchX: 102 },
      { stretchY: 98 },
    ];
    for (const change of changes) {
      const params = { ...DEFAULT_TWIN_PARAMS, ...change };
      expect(isDefaultTwinPhoto(params)).toBe(false);
      expect(twinPhotoSource("harin", params)).not.toBe(base);
    }
  });

  it("같은 값이라도 프리셋이 다르면 재료가 다르다", () => {
    const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: 3 };
    expect(twinPhotoSource("harin", params)).not.toBe(twinPhotoSource("yuna", params));
  });
});
