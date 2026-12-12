import { describe, expect, it } from "vitest";
import {
  DEFAULT_TWIN_PARAMS,
  isDefaultTwinPhoto,
  TWIN_EDIT_PARTS,
  twinPhotoSource,
  type TwinEditItem,
  type TwinParams,
} from "./twin-params";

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

describe("조절 항목 목록과 해시 재료", () => {
  it("목록 구조로 바꾼 뒤에도 지금 항목의 해시 재료 꼴이 그대로다", () => {
    const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: 3 };
    expect(twinPhotoSource("harin", params)).toBe(
      "harin|draw5|bodyPreset=original;eyeSize=0;faceWidth=3;shoulderWidth=0;stretchX=100;stretchY=100",
    );
    const curvy = { ...DEFAULT_TWIN_PARAMS, bodyPreset: "curvy" as const, stretchX: 104 };
    expect(twinPhotoSource("moa", curvy)).toBe(
      "moa|draw5|bodyPreset=curvy;eyeSize=0;faceWidth=0;shoulderWidth=0;stretchX=104;stretchY=100",
    );
  });

  // 새 항목을 더한 뒤를 흉내 낸다. 아직 TwinParams 에 없는 선택 키라 형을 바꿔 넣는다.
  const eyeTail = {
    control: "slider",
    key: "eyeTail",
    label: "눈 앞트임",
    range: { min: -5, max: 5 },
    photo: true,
    describe: (value: number) => `눈 앞트임 ${value}`,
  } as unknown as TwinEditItem;

  it("새 항목이 처음 값이면 해시 재료가 바뀌지 않는다", () => {
    const items = [...TWIN_EDIT_PARTS.flatMap((part) => part.items), eyeTail];
    const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: 3 };
    expect(twinPhotoSource("harin", params, items)).toBe(twinPhotoSource("harin", params));
    const zero = { ...params, eyeTail: 0 } as TwinParams;
    expect(twinPhotoSource("harin", zero, items)).toBe(twinPhotoSource("harin", params));
  });

  it("새 항목을 처음 값에서 바꾸면 재료 끝에 그 키만 붙는다", () => {
    const items = [...TWIN_EDIT_PARTS.flatMap((part) => part.items), eyeTail];
    const params = { ...DEFAULT_TWIN_PARAMS, eyeTail: 2 } as TwinParams;
    expect(twinPhotoSource("harin", params, items)).toBe(
      "harin|draw5|bodyPreset=original;eyeSize=0;faceWidth=0;shoulderWidth=0;stretchX=100;stretchY=100;eyeTail=2",
    );
  });
});
