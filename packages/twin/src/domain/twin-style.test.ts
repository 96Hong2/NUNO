import { describe, expect, it } from "vitest";
import { PRESET_TWIN_KEYS } from "./preset-twin-key";
import {
  chooseTwinPick,
  clampTwinParams,
  DEFAULT_TWIN_PARAMS,
  describeTwinParams,
  isDefaultTwinParams,
  isDefaultTwinPhoto,
  pickTwinItems,
  resetTwinItems,
  sameTwinParams,
  twinEditPart,
  twinHairOf,
  twinPhotoSource,
  type TwinParams,
} from "./twin-params";
import { PRESET_DEFAULT_HAIR, TWIN_HAIRS, TWIN_MAKEUP_NAMES, TWIN_MAKEUPS } from "./twin-style";

const SAVED_BEFORE_PICKS =
  '{"faceWidth":3,"eyeSize":-2,"bodyPreset":"slim","shoulderWidth":1,"stretchX":104,"stretchY":98,"heightCm":170}';

describe("헤어와 메이크업 고르기 항목", () => {
  it("헤어 여덟과 메이크업 다섯을 썸네일 순서로 두고, 메이크업만 맨 앞에 「없음」 이 있다", () => {
    const hair = twinEditPart("hair").items[0];
    const makeup = twinEditPart("makeup").items[0];
    expect(hair).toMatchObject({ control: "pick", key: "hair", options: TWIN_HAIRS });
    expect(hair && "noneLabel" in hair ? hair.noneLabel : undefined).toBeUndefined();
    expect(makeup).toMatchObject({ control: "pick", key: "makeup", noneLabel: "없음" });
    expect(TWIN_MAKEUPS.map((key) => TWIN_MAKEUP_NAMES[key])).toEqual([
      "청순 내추럴",
      "핑크 블러셔",
      "글로시 로즈",
      "와인 무드",
      "퍼플 포인트",
    ]);
  });

  it("트윈마다 기본 머리는 헤어 샘플 하나이고, 고르지 않으면 기본 머리로 읽는다", () => {
    for (const preset of PRESET_TWIN_KEYS) {
      expect(TWIN_HAIRS).toContain(PRESET_DEFAULT_HAIR[preset]);
      expect(twinHairOf(preset, DEFAULT_TWIN_PARAMS)).toBe(PRESET_DEFAULT_HAIR[preset]);
    }
    expect(twinHairOf("yuna", { ...DEFAULT_TWIN_PARAMS, hair: "messy-bun" })).toBe("messy-bun");
  });

  it("기본 머리나 「없음」 을 고르면 키를 지워 처음 값과 같고, 다른 샘플은 키로 남는다", () => {
    const yunaDefault = PRESET_DEFAULT_HAIR.yuna;
    const other = TWIN_HAIRS.find((key) => key !== yunaDefault) ?? "messy-bun";
    const withHair = chooseTwinPick("yuna", DEFAULT_TWIN_PARAMS, "hair", other);
    expect(withHair.hair).toBe(other);
    expect(isDefaultTwinParams(withHair)).toBe(false);
    const back = chooseTwinPick("yuna", withHair, "hair", yunaDefault);
    expect("hair" in back).toBe(false);
    expect(isDefaultTwinParams(back)).toBe(true);

    const withMakeup = chooseTwinPick("yuna", DEFAULT_TWIN_PARAMS, "makeup", "pink-blush");
    expect(withMakeup.makeup).toBe("pink-blush");
    const none = chooseTwinPick("yuna", withMakeup, "makeup", null);
    expect("makeup" in none).toBe(false);
    expect(sameTwinParams(none, DEFAULT_TWIN_PARAMS)).toBe(true);
  });

  it("다른 트윈의 기본 머리는 이 트윈에서는 고른 샘플이다", () => {
    const serinHair = PRESET_DEFAULT_HAIR.serin;
    expect(serinHair).not.toBe(PRESET_DEFAULT_HAIR.yuna);
    expect(chooseTwinPick("yuna", DEFAULT_TWIN_PARAMS, "hair", serinHair).hair).toBe(serinHair);
  });
});

describe("고르기 항목의 저장 꼴과 읽기", () => {
  it("고르기 항목 전에 저장한 판은 헤어와 메이크업 키 없이 그대로 읽고, 화면도 처음 값이다", () => {
    const params = clampTwinParams(JSON.parse(SAVED_BEFORE_PICKS) as unknown);
    expect(Object.keys(params).sort()).toEqual([
      "bodyPreset",
      "eyeSize",
      "faceWidth",
      "heightCm",
      "shoulderWidth",
      "stretchX",
      "stretchY",
    ]);
    expect(describeTwinParams(params)).toBe(
      "얼굴 폭 3, 눈 크기 -2, 가는 체형, 어깨 폭 1, 좌우 104%, 위아래 98%, 키 170cm",
    );
  });

  it("고른 샘플은 읽고, 모르는 샘플 키는 버린다", () => {
    const read = clampTwinParams({ hair: "wave-bang", makeup: "wine-mood" });
    expect(read.hair).toBe("wave-bang");
    expect(read.makeup).toBe("wine-mood");
    for (const bad of ["Wave-bang", "", "bob", 3, null, {}]) {
      const params = clampTwinParams({ hair: bad, makeup: bad });
      expect("hair" in params).toBe(false);
      expect("makeup" in params).toBe(false);
    }
  });

  it("저장 패치는 고르지 않은 항목을 undefined 로 넣어 옛 샘플 키를 지운다", () => {
    const saved: TwinParams = { ...DEFAULT_TWIN_PARAMS, hair: "layered", makeup: "natural" };
    const draft = resetTwinItems(saved, twinEditPart("makeup").items);
    const patch = pickTwinItems(draft, [
      ...twinEditPart("hair").items,
      ...twinEditPart("makeup").items,
    ]);
    expect(patch).toEqual({ hair: "layered", makeup: undefined });
    const merged = clampTwinParams({ ...saved, ...patch });
    expect(merged.hair).toBe("layered");
    expect("makeup" in merged).toBe(false);
  });

  it("접근 이름은 고른 헤어와 메이크업만 덧붙인다", () => {
    const params = {
      ...DEFAULT_TWIN_PARAMS,
      hair: "hime-bang" as const,
      makeup: "natural" as const,
    };
    expect(describeTwinParams(params)).toBe(
      "얼굴 폭 0, 눈 크기 0, 헤어 일자 앞머리, 메이크업 청순 내추럴, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm",
    );
  });
});

describe("고르기 항목과 해시 재료", () => {
  const before =
    "harin|draw1|bodyPreset=original;eyeSize=0;faceWidth=3;shoulderWidth=0;stretchX=100;stretchY=100";

  it("헤어와 메이크업을 고르지 않은 트윈은 해시 재료가 고르기 항목 전과 같다", () => {
    const params = clampTwinParams({ ...DEFAULT_TWIN_PARAMS, faceWidth: 3 });
    expect(twinPhotoSource("harin", params)).toBe(before);
    const backToDefault = chooseTwinPick(
      "harin",
      chooseTwinPick("harin", params, "hair", "layered"),
      "hair",
      PRESET_DEFAULT_HAIR.harin,
    );
    expect(twinPhotoSource("harin", backToDefault)).toBe(before);
  });

  it("고른 헤어와 메이크업은 재료 끝에 이름 순으로 붙고 기본 사진이 아니다", () => {
    const hair = { ...DEFAULT_TWIN_PARAMS, faceWidth: 3, hair: "layered" as const };
    expect(twinPhotoSource("harin", hair)).toBe(`${before};hair=layered`);
    expect(isDefaultTwinPhoto(hair)).toBe(false);
    const both = { ...hair, makeup: "pink-blush" as const };
    expect(twinPhotoSource("harin", both)).toBe(`${before};hair=layered;makeup=pink-blush`);
    const makeupOnly = { ...DEFAULT_TWIN_PARAMS, makeup: "natural" as const };
    expect(isDefaultTwinPhoto(makeupOnly)).toBe(false);
  });
});
