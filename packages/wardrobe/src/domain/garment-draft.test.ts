import { describe, expect, it } from "vitest";
import { DEFAULT_PLACEMENT } from "./placement";
import { draftStepTrail, NO_EDITS, readDraftContent } from "./garment-draft";

const photo = JSON.stringify({
  cutoutSource: "vision",
  face: null,
  hadPerson: false,
  width: 768,
  height: 1024,
});

const form = {
  category: "outer",
  color: "brown",
  seasons: ["fall", "winter"],
  name: "브라운 코트",
  nameEdited: true,
  closet: "wanted",
  brand: "누노",
  price: "39,000",
  link: "shop.example.com/a",
  sizeLabel: "M",
  measurements: { length: "70" },
  placement: { x: 0.1, y: -0.05, scale: 1.2 },
  accessorySpot: "legwear",
};

describe("손보던 옷 초안 읽기", () => {
  it("저장한 값을 그대로 되살린다", () => {
    const edits = {
      crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.6 },
      rotation: 90,
      strokes: [{ mode: "erase", radius: 0.03, points: [{ x: 0.4, y: 0.5 }] }],
    };
    const content = readDraftContent({
      step: "fit",
      photo,
      edits: JSON.stringify(edits),
      form: JSON.stringify(form),
    });
    expect(content).toEqual({
      step: "fit",
      photo: {
        cutoutSource: "vision",
        face: null,
        hadPerson: false,
        width: 768,
        height: 1024,
        originalChosen: false,
      },
      edits,
      form,
    });
  });

  it("사진 값을 읽지 못하면 되살리지 않는다", () => {
    for (const broken of [
      "{",
      "null",
      JSON.stringify({ cutoutSource: "magic", width: 1, height: 1 }),
      JSON.stringify({ cutoutSource: "none", width: 0, height: 10 }),
    ]) {
      expect(
        readDraftContent({ step: "cutout", photo: broken, edits: "{}", form: null }),
      ).toBeNull();
    }
  });

  it("손본 값의 모르는 칸은 버리고 기본값을 채운다", () => {
    const content = readDraftContent({
      step: "cutout",
      photo,
      edits: JSON.stringify({
        crop: { x: -1, y: 0, width: 2, height: 1 },
        rotation: 45,
        strokes: [
          {
            mode: "erase",
            radius: 0.03,
            points: [
              { x: 0.1, y: 0.2 },
              { x: "a", y: 1 },
            ],
          },
          { mode: "paint", radius: 0.03, points: [{ x: 0.1, y: 0.2 }] },
          { mode: "restore", radius: -1, points: [{ x: 0.1, y: 0.2 }] },
          { mode: "cover", radius: 0.02, points: [] },
        ],
      }),
      form: null,
    });
    expect(content?.edits).toEqual({
      crop: { x: 0, y: 0, width: 1, height: 1 },
      rotation: 0,
      strokes: [{ mode: "erase", radius: 0.03, points: [{ x: 0.1, y: 0.2 }] }],
    });
    expect(readDraftContent({ step: "cutout", photo, edits: "[]", form: null })?.edits).toEqual(
      NO_EDITS,
    );
  });

  it("입력 칸의 모르는 값은 버리고 기본값을 채운다", () => {
    const content = readDraftContent({
      step: "info",
      photo,
      edits: "{}",
      form: JSON.stringify({
        category: "hat",
        color: "pink",
        seasons: ["fall", "monsoon", "fall"],
        nameEdited: "yes",
        closet: "box",
        brand: 3,
        sizeLabel: "XXXL",
        measurements: { length: "70", chest: 52 },
        placement: { x: 0.1, y: "0" },
        accessorySpot: "ear",
      }),
    });
    expect(content?.form).toEqual({
      category: "top",
      color: "black",
      seasons: ["fall"],
      name: "블랙 상의",
      nameEdited: false,
      closet: "mine",
      brand: "",
      price: "",
      link: "",
      sizeLabel: null,
      measurements: { length: "70" },
      placement: DEFAULT_PLACEMENT,
      accessorySpot: null,
    });
  });

  it("단계 값을 화면이 열 수 있는 단계로 고친다", () => {
    const read = (step: string, formText: string | null, photoText = photo) =>
      readDraftContent({ step, photo: photoText, edits: "{}", form: formText })?.step;
    const personPhoto = JSON.stringify({
      cutoutSource: "none",
      face: { x: 0.4, y: 0.05, width: 0.2, height: 0.15 },
      hadPerson: false,
      width: 768,
      height: 1024,
    });
    // 모르는 단계는 2 / 4 부터 연다.
    expect(read("done", null)).toBe("cutout");
    // 4 / 4 인데 입력 값이 없으면 3 / 4 부터 연다.
    expect(read("fit", null)).toBe("info");
    expect(read("fit", JSON.stringify(form))).toBe("fit");
    // 사람이 없는 사진은 자르기 화면이 없다.
    expect(read("crop", null)).toBe("cutout");
    expect(read("crop", null, personPhoto)).toBe("crop");
  });

  it("얼굴 네모가 있으면 사람이 든 사진으로 읽는다", () => {
    const content = readDraftContent({
      step: "crop",
      photo: JSON.stringify({
        cutoutSource: "vision",
        face: { x: 0.4, y: 0.05, width: 0.2, height: 0.15 },
        hadPerson: false,
        width: 768,
        height: 1024,
      }),
      edits: "{}",
      form: null,
    });
    expect(content?.photo.hadPerson).toBe(true);
  });
});

describe("다시 열 때 쌓을 화면", () => {
  it("사람이 없는 사진은 2 / 4 부터, 사람이 든 사진은 자르기부터 그 단계까지 쌓는다", () => {
    expect(draftStepTrail("cutout", false)).toEqual(["cutout"]);
    expect(draftStepTrail("fit", false)).toEqual(["cutout", "info", "fit"]);
    expect(draftStepTrail("info", true)).toEqual(["crop", "cutout", "info"]);
    expect(draftStepTrail("crop", true)).toEqual(["crop"]);
  });
});

describe("배경을 지우지 못한 사진에서 원본 손보기를 골랐는지", () => {
  it("저장한 값이 true 일 때만 고른 것으로 읽는다", () => {
    const read = (originalChosen: unknown) =>
      readDraftContent({
        step: "cutout",
        photo: JSON.stringify({
          ...(JSON.parse(photo) as Record<string, unknown>),
          cutoutSource: "none",
          originalChosen,
        }),
        edits: "{}",
        form: null,
      })?.photo.originalChosen;
    expect(read(true)).toBe(true);
    expect(read(false)).toBe(false);
    expect(read("true")).toBe(false);
    expect(read(undefined)).toBe(false);
  });
});
