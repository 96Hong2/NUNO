import { describe, expect, expectTypeOf, it } from "vitest";
import {
  BODY_PRESET_NAMES,
  BODY_PRESETS,
  clampTwinParams,
  DEFAULT_TWIN_PARAMS,
  describeTwinParams,
  isDefaultTwinParams,
  pickTwinItems,
  resetTwinItems,
  sameTwinParams,
  TWIN_EDIT_PARTS,
  TWIN_PARAM_RANGES,
  twinEditPart,
  twinParamValue,
  type TwinParams,
  type TwinParamsNumberKey,
} from "./twin-params";

const NUMBER_KEYS: TwinParamsNumberKey[] = [
  "faceWidth",
  "eyeSize",
  "shoulderWidth",
  "stretchX",
  "stretchY",
  "heightCm",
];

describe("막대 값 범위", () => {
  it("얼굴 폭, 눈 크기, 어깨 폭은 -5~5, 좌우는 85~115%, 위아래는 90~108%, 키는 145~185cm 다", () => {
    expect(TWIN_PARAM_RANGES).toEqual({
      faceWidth: { min: -5, max: 5 },
      eyeSize: { min: -5, max: 5 },
      shoulderWidth: { min: -5, max: 5 },
      stretchX: { min: 85, max: 115 },
      stretchY: { min: 90, max: 108 },
      heightCm: { min: 145, max: 185 },
    });
  });

  it("처음 값은 막대 0, 처음 체형, 좌우와 위아래 100%, 키 162cm 다", () => {
    expect(DEFAULT_TWIN_PARAMS).toEqual({
      faceWidth: 0,
      eyeSize: 0,
      bodyPreset: "original",
      shoulderWidth: 0,
      stretchX: 100,
      stretchY: 100,
      heightCm: 162,
    });
    expect(isDefaultTwinParams(clampTwinParams({}))).toBe(true);
  });

  it("범위 밖 값은 가까운 끝값으로 잘리고, 범위 안 값은 그대로다", () => {
    for (const key of NUMBER_KEYS) {
      const { min, max } = TWIN_PARAM_RANGES[key];
      for (const over of [max + 0.5, max + 1, max * 10 + 100, Number.MAX_VALUE]) {
        expect(clampTwinParams({ [key]: over })[key]).toBe(max);
      }
      for (const under of [min - 0.5, min - 1, -Number.MAX_VALUE]) {
        expect(clampTwinParams({ [key]: under })[key]).toBe(min);
      }
      for (let step = 0; step <= 10; step += 1) {
        const inside = min + ((max - min) * step) / 10;
        expect(clampTwinParams({ [key]: inside })[key]).toBe(inside);
      }
    }
  });

  it("숫자가 아니거나 빠진 칸은 처음 값으로 채운다", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity, "3", null, undefined, {}, true]) {
      const params = clampTwinParams({
        faceWidth: bad,
        eyeSize: bad,
        shoulderWidth: bad,
        stretchX: bad,
        stretchY: bad,
        heightCm: bad,
        bodyPreset: bad,
      });
      expect(params).toEqual(DEFAULT_TWIN_PARAMS);
    }
    for (const input of [null, undefined, "x", 3, []]) {
      expect(clampTwinParams(input)).toEqual(DEFAULT_TWIN_PARAMS);
    }
  });

  it("칩 이름이 아닌 체형은 처음 체형이 된다", () => {
    for (const bad of ["Curvy", "", "thin", " slim"]) {
      expect(clampTwinParams({ bodyPreset: bad }).bodyPreset).toBe("original");
    }
    for (const preset of BODY_PRESETS) {
      expect(clampTwinParams({ bodyPreset: preset }).bodyPreset).toBe(preset);
    }
  });

  it("처음 값과 하나라도 다르면 처음 값이 아니다", () => {
    expect(isDefaultTwinParams({ ...DEFAULT_TWIN_PARAMS, stretchX: 102 })).toBe(false);
    expect(isDefaultTwinParams({ ...DEFAULT_TWIN_PARAMS, bodyPreset: "curvy" })).toBe(false);
    expect(isDefaultTwinParams({ ...DEFAULT_TWIN_PARAMS, heightCm: 163 })).toBe(false);
  });
});

describe("체형 고르기 칩", () => {
  it("와이어프레임 순서대로 여섯 칩이 있다", () => {
    expect(BODY_PRESETS.map((preset) => BODY_PRESET_NAMES[preset])).toEqual([
      "처음 체형",
      "가는 체형",
      "보통",
      "곡선 체형",
      "탄탄한 체형",
      "여유 있는 체형",
    ]);
  });
});

describe("꾸미기 부위와 조절 항목 목록", () => {
  it("부위는 기본 모습, 얼굴형, 눈, 헤어, 메이크업, 체형 순서이고 항목은 저장 꼴의 키를 그대로 쓴다", () => {
    expect(TWIN_EDIT_PARTS.map((part) => part.label)).toEqual([
      "기본 모습",
      "얼굴형",
      "눈",
      "헤어",
      "메이크업",
      "체형",
    ]);
    expect(TWIN_EDIT_PARTS.map((part) => part.items.map((item) => item.key))).toEqual([
      [],
      ["faceWidth"],
      ["eyeSize"],
      ["hair"],
      ["makeup"],
      ["bodyPreset", "shoulderWidth", "stretchX", "stretchY", "heightCm"],
    ]);
  });

  it("목록 구조 전에 저장한 판을 그대로 읽는다", () => {
    const saved = JSON.parse(
      '{"faceWidth":3,"eyeSize":-2,"bodyPreset":"slim","shoulderWidth":1,"stretchX":104,"stretchY":98,"heightCm":170}',
    ) as unknown;
    expect(clampTwinParams(saved)).toEqual({
      faceWidth: 3,
      eyeSize: -2,
      bodyPreset: "slim",
      shoulderWidth: 1,
      stretchX: 104,
      stretchY: 98,
      heightCm: 170,
    });
  });

  it("접근 이름은 목록 순서로 잇는다", () => {
    const params = { ...DEFAULT_TWIN_PARAMS, eyeSize: 2, shoulderWidth: 3, stretchX: 104 };
    expect(describeTwinParams(params)).toBe(
      "얼굴 폭 0, 눈 크기 2, 처음 체형, 어깨 폭 3, 좌우 104%, 위아래 100%, 키 162cm",
    );
  });

  it("고른 부위 항목만 처음 값으로 되돌리고, 비교는 모든 항목을 본다", () => {
    const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: 4, eyeSize: 2, stretchX: 104 };
    const reset = resetTwinItems(params, twinEditPart("face").items);
    expect(reset).toEqual({ ...params, faceWidth: 0 });
    expect(sameTwinParams(reset, params)).toBe(false);
    expect(sameTwinParams({ ...reset, faceWidth: 4 }, params)).toBe(true);
    expect(pickTwinItems(params, twinEditPart("eyes").items)).toEqual({ eyeSize: 2 });
  });
});

describe("숫자 항목 값 읽기", () => {
  it("저장한 값을 읽고, 빠진 선택 키는 0 으로 읽는다", () => {
    const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: 3 };
    expect(twinParamValue(params, "faceWidth")).toBe(3);
    expect(twinParamValue(params, "heightCm")).toBe(162);
    // 새 항목을 더한 뒤를 흉내 낸다. 선택 키를 더한 꼴로도 타입 검사가 통과하고 숫자를 돌려준다.
    type WithEyeTail = TwinParams & { eyeTail?: number };
    const old: WithEyeTail = { ...DEFAULT_TWIN_PARAMS };
    const value: number = twinParamValue(old, "eyeTail");
    expect(value).toBe(0);
    expect(twinParamValue({ ...old, eyeTail: 2 }, "eyeTail")).toBe(2);
    expectTypeOf(twinParamValue<WithEyeTail>)
      .parameter(1)
      .toEqualTypeOf<
        "faceWidth" | "eyeSize" | "shoulderWidth" | "stretchX" | "stretchY" | "heightCm" | "eyeTail"
      >();
  });
});
