import { describe, expect, it } from "vitest";
import { legLengthGrowth } from "./twin-body-warp";
import { heightScale, parseHeightCm, stageHeightScale, twinHeightText } from "./twin-height";
import { DEFAULT_TWIN_PARAMS, describeTwinParams } from "./twin-params";

// 기대값은 plan_T9 결정 29(키 145~185, 기본 162)와 와이어프레임 v31 체형 편집 배율 1 + (키 - 162) / 162 × 0.9 에서 가져온다.
describe("키 배율", () => {
  it("기본 키 162cm 는 배율 1 이고, 키가 클수록 배율이 크다", () => {
    expect(heightScale(162)).toBe(1);
    expect(heightScale(185)).toBeCloseTo(1 + (23 / 162) * 0.9, 10);
    expect(heightScale(145)).toBeCloseTo(1 - (17 / 162) * 0.9, 10);
    for (let height = 145; height < 185; height += 1) {
      expect(heightScale(height + 1)).toBeGreaterThan(heightScale(height));
    }
  });

  it("범위 밖 키는 끝값의 배율이다", () => {
    expect(heightScale(200)).toBe(heightScale(185));
    expect(heightScale(100)).toBe(heightScale(145));
    expect(heightScale(Number.NaN)).toBe(1);
  });

  it("무대 배율은 기본 키 162cm 가 1 이라, 위아래를 어떻게 늘려도 처음 키 트윈 크기는 그대로다", () => {
    for (let stretchY = 90; stretchY <= 108; stretchY += 1) {
      expect(stageHeightScale(162, stretchY)).toBe(1);
    }
    expect(stageHeightScale(162)).toBe(1);
  });

  it("다리 길이를 늘려도 키 배율, 위아래 늘림, 다리 길이 배율을 곱한 값은 1.08 을 넘지 않고, 그 안이면 크기는 그대로다", () => {
    expect(stageHeightScale(162, 100, 100)).toBe(1);
    expect(stageHeightScale(162, 108, -100)).toBe(1);
    for (const [height, stretchY] of [
      [162, 108],
      [185, 100],
      [185, 108],
      [175, 104],
    ] as const) {
      const total = stageHeightScale(height, stretchY, 100) * (stretchY / 100) * legLengthGrowth(100);
      expect(total).toBeLessThanOrEqual(1.08 + 1e-9);
    }
  });

  it("162cm 보다 작은 키는 키 배율 그대로 줄어든다", () => {
    for (let height = 145; height <= 162; height += 1) {
      expect(stageHeightScale(height)).toBe(heightScale(height));
      expect(stageHeightScale(height, 108)).toBe(heightScale(height));
    }
  });

  it("큰 키는 키 배율과 위아래 늘림을 곱한 값이 1.08 을 넘지 않게 자른다", () => {
    // 1.08 은 처음 키에 위아래 108% 를 걸었을 때의 높이, 곧 머리가 상자 안에 남는 끝값이다.
    expect(stageHeightScale(185)).toBeCloseTo(1.08, 10);
    expect(stageHeightScale(185, 108)).toBe(1);
    expect(stageHeightScale(170)).toBeCloseTo(heightScale(170), 10);
    for (let height = 145; height <= 185; height += 1) {
      for (let stretchY = 90; stretchY <= 108; stretchY += 1) {
        const scale = stageHeightScale(height, stretchY);
        expect(scale).toBeLessThanOrEqual(heightScale(height));
        expect(scale * Math.max(1, stretchY / 100)).toBeLessThanOrEqual(1.08 + 1e-9);
      }
      expect(stageHeightScale(height + 1)).toBeGreaterThanOrEqual(stageHeightScale(height));
    }
  });
});

describe("키 칸 글자 읽기", () => {
  it("145~185 사이 정수만 키로 읽는다", () => {
    expect(parseHeightCm("145")).toBe(145);
    expect(parseHeightCm("185")).toBe(185);
    expect(parseHeightCm(" 170 ")).toBe(170);
  });

  it("범위 밖, 빈칸, 숫자가 아닌 글자는 키가 아니다", () => {
    for (const bad of ["144", "186", "200", "0", "", " ", "17", "1700", "170.5", "-160", "17a", "1e2", "+170", "１７０"]) {
      expect(parseHeightCm(bad)).toBeNull();
    }
  });
});

describe("트윈 그림 접근 이름", () => {
  it("끝에 키를 cm 로 붙인다", () => {
    expect(describeTwinParams({ ...DEFAULT_TWIN_PARAMS, heightCm: 175 })).toBe(
      "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 175cm",
    );
  });
});

// 기대값은 와이어프레임 v34 「트윈 바꾸기」 시트의 이름 아래 글자 「162cm」 다.
describe("키 글자", () => {
  it("키를 cm 를 붙인 글자로 쓴다", () => {
    expect(twinHeightText(162)).toBe("162cm");
    expect(twinHeightText(165)).toBe("165cm");
  });
});
