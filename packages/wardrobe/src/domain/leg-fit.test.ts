import { describe, expect, it } from "vitest";
import { fitLegs, legBands, legRuns, type AlphaGrid } from "./leg-fit";

// 기대값은 plan_UX7 결정 6, 7(리뷰 반영): 두 다리 덩어리를 갈라 무릎 높이 트윈 다리 가운데로 옮긴다.
// 덩어리가 꼭 둘이어야 하고, 덩어리 폭이 트윈 다리 간격의 1.4배를 넘으면 넓은 바지라 맞추지 않는다.
// 한쪽을 옮기는 거리는 옷 두 다리 간격의 0.25배까지다.

/** 폭 100, 높이 100 격자. 모든 줄에 같은 덩어리 [시작, 끝) 칸을 칠한다 */
function grid(runs: readonly (readonly [number, number])[], size = 100): AlphaGrid {
  const alpha = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (const [start, end] of runs) alpha.fill(255, y * size + start, y * size + end);
  }
  return { width: size, height: size, alpha };
}

/** 위 waistRows 줄은 허리 덩어리 하나 [20, 85), 그 아래 줄은 두 다리 덩어리를 칠한 폭 100 격자 */
function legging(waistRows: number, legs: readonly (readonly [number, number])[]): AlphaGrid {
  const base = grid(legs);
  for (let y = 0; y < waistRows; y += 1) base.alpha.fill(255, y * 100 + 20, y * 100 + 85);
  return base;
}

/** 무릎 x 0.45, 0.54(높이 0.685), 발목 x 0.47, 0.535(높이 0.875)인 몸 점 */
const POSE: number[][] = Array.from({ length: 33 }, () => [0.5, 0.5]);
POSE[25] = [0.54, 0.685];
POSE[26] = [0.45, 0.685];
POSE[27] = [0.535, 0.875];
POSE[28] = [0.47, 0.875];

/** 위 끝 0.4, 폭 0.2. 높이 0.3 이면 그림 안쪽 끝 줄(95%)이 무릎 높이라 무릎 줄 하나만 잰다 */
const KNEE_ONLY = { x: 0.39, y: 0.4, width: 0.2, height: 0.3 };

describe("legRuns", () => {
  it("덩어리 둘의 가운데와 폭을 그림 폭 비율로 낸다", () => {
    expect(
      legRuns(
        grid([
          [20, 30],
          [70, 80],
        ]),
        0.5,
      ),
    ).toEqual([
      { center: 0.25, width: 0.1 },
      { center: 0.75, width: 0.1 },
    ]);
  });

  it("덩어리 하나, 셋, 빈 줄", () => {
    expect(legRuns(grid([[10, 90]]), 0.5)).toEqual([{ center: 0.5, width: 0.8 }]);
    expect(
      legRuns(
        grid([
          [0, 10],
          [40, 50],
          [90, 100],
        ]),
        0.5,
      ),
    ).toHaveLength(3);
    expect(legRuns(grid([]), 0.5)).toEqual([]);
  });

  it("그림 폭 2%보다 좁은 번짐은 세지 않는다", () => {
    expect(
      legRuns(
        grid([
          [5, 6],
          [20, 30],
        ]),
        0.5,
      ),
    ).toEqual([{ center: 0.25, width: 0.1 }]);
  });
});

describe("fitLegs", () => {
  it("트윈보다 넓은 두 다리를 무릎 가운데로 좁힌다", () => {
    // 트윈 무릎은 상자 폭의 0.30, 0.75 자리다. 옷 다리는 0.25, 0.80 이다.
    const fit = fitLegs(
      KNEE_ONLY,
      grid([
        [20, 30],
        [75, 85],
      ]),
      POSE,
    );
    expect(fit?.left).toBeCloseTo(0.05, 6);
    expect(fit?.right).toBeCloseTo(-0.05, 6);
    // 왼쪽 덩어리 오른쪽 끝 0.30 과 오른쪽 덩어리 왼쪽 끝 0.75 의 가운데에서 가른다.
    expect(fit?.split).toBeCloseTo(0.525, 6);
  });

  it("간격이 같고 가운데만 어긋나면 두 절반을 같은 거리만큼 옮긴다", () => {
    const fit = fitLegs(
      KNEE_ONLY,
      grid([
        [30, 40],
        [75, 85],
      ]),
      POSE,
    );
    expect(fit?.left).toBeCloseTo(-0.05, 6);
    expect(fit?.right).toBeCloseTo(-0.05, 6);
  });

  it("무릎 줄이 그림 위 끝보다 위면 그림 안쪽 위 줄에서 무릎과 발목 사이 트윈 다리 가운데로 맞춘다", () => {
    // 레그워머 상자는 0.76 에서 시작해 무릎(0.685)보다 아래다. 위 끝 5% 줄 0.77 은 무릎과 발목 사이 거리의 0.447 자리다.
    const frame = { x: 0.39, y: 0.76, width: 0.2, height: 0.2 };
    const t = (0.77 - 0.685) / (0.875 - 0.685);
    const twinLeft = (0.45 + (0.47 - 0.45) * t - 0.39) / 0.2;
    const twinRight = (0.54 + (0.535 - 0.54) * t - 0.39) / 0.2;
    const fit = fitLegs(
      frame,
      grid([
        [25, 35],
        [70, 80],
      ]),
      POSE,
    );
    expect(fit?.left).toBeCloseTo(twinLeft - 0.3, 6);
    expect(fit?.right).toBeCloseTo(twinRight - 0.75, 6);
  });

  it("덩어리 폭이 트윈 다리 간격의 1.4배를 넘는 넓은 바지는 맞추지 않는다", () => {
    // 상자 폭 0.4 의 40% 는 사진 폭 0.16 이다. 무릎 간격 0.09 의 1.4배(0.126)보다 넓다.
    const wide = { x: 0.3, y: 0.4, width: 0.4, height: 0.3 };
    expect(
      fitLegs(
        wide,
        grid([
          [5, 45],
          [55, 95],
        ]),
        POSE,
      ),
    ).toBeNull();
  });

  it("잴 줄이 그림 안에 없거나 덩어리가 둘이 아니면 맞추지 않는다", () => {
    const shorts = { x: 0.39, y: 0.4, width: 0.2, height: 0.15 };
    expect(
      fitLegs(
        shorts,
        grid([
          [20, 30],
          [75, 85],
        ]),
        POSE,
      ),
    ).toBeNull();
    expect(fitLegs(KNEE_ONLY, grid([[10, 90]]), POSE)).toBeNull();
    expect(
      fitLegs(
        KNEE_ONLY,
        grid([
          [0, 10],
          [40, 50],
          [90, 100],
        ]),
        POSE,
      ),
    ).toBeNull();
  });

  it("한쪽을 옮기는 거리는 옷 두 다리 간격의 0.25배에서 멈춘다", () => {
    // 옷 다리 0.05, 0.95(간격 0.9)라 0.225 까지만 옮긴다. 오른쪽이 원하는 -0.2 는 한도 안이다.
    const fit = fitLegs(
      KNEE_ONLY,
      grid([
        [2, 8],
        [92, 98],
      ]),
      POSE,
    );
    expect(fit?.left).toBeCloseTo(0.225, 6);
    expect(fit?.right).toBeCloseTo(-0.2, 6);
  });
});

describe("가랑이 줄과 띠", () => {
  it("무릎 줄에서 위로 덩어리가 둘인 줄이 끊기는 곳을 가랑이 줄로 낸다", () => {
    const fit = fitLegs(
      KNEE_ONLY,
      legging(40, [
        [20, 30],
        [75, 85],
      ]),
      POSE,
    );
    expect(fit?.crotch).toBeCloseTo(0.4, 6);
    // KNEE_ONLY 는 그림 안쪽 끝 줄(95%)이 무릎 줄이다.
    expect(fit?.knee).toBeCloseTo(0.95, 6);
  });

  it("가랑이 위 띠는 옮기지 않아 허리와 골반이 제자리이고 두 절반 사이에 틈이 없다", () => {
    const bands = legBands({ split: 0.5, left: 0.05, right: -0.05, crotch: 0.4, knee: 0.7 });
    expect(bands[0]).toEqual({
      top: 0,
      bottom: 0.4,
      left: { from: 0, to: 0 },
      right: { from: 0, to: 0 },
    });
  });

  it("가랑이에서 무릎까지는 0 에서 시작해 무릎 줄에서 다 옮기고, 무릎 아래는 다 옮긴 채다", () => {
    const bands = legBands({ split: 0.5, left: 0.06, right: -0.04, crotch: 0.4, knee: 0.7 });
    expect(bands).toHaveLength(3);
    expect(bands[1]).toEqual({
      top: 0.4,
      bottom: 0.7,
      left: { from: 0, to: 0.06 },
      right: { from: 0, to: -0.04 },
    });
    expect(bands[2]).toEqual({
      top: 0.7,
      bottom: 1,
      left: { from: 0.06, to: 0.06 },
      right: { from: -0.04, to: -0.04 },
    });
  });

  it("그림 위 끝까지 두 다리인 레그워머는 가랑이 줄이 0 이라 위 끝부터 옮긴다", () => {
    const fit = fitLegs(
      KNEE_ONLY,
      grid([
        [20, 30],
        [75, 85],
      ]),
      POSE,
    );
    expect(fit?.crotch).toBe(0);
    // 가랑이 위 띠는 높이가 0 이라 빠지고, 첫 띠가 위 끝부터 기울어진다.
    expect(fit && legBands(fit)[0]).toMatchObject({ top: 0, left: { from: 0 } });
  });
});
