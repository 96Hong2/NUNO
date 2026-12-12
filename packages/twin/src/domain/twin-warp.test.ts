import { describe, expect, it } from "vitest";
import {
  BODY_PRESETS,
  DEFAULT_TWIN_PARAMS,
  TWIN_PARAM_RANGES,
  type BodyPreset,
  type TwinParams,
} from "./twin-params";
import {
  pointsOnMesh,
  warpBox,
  warpMesh,
  warpPose,
  type TwinLandmarks,
  type TwinMesh,
  type TwinPoint,
} from "./twin-warp";

// 하린 landmarks.json 의 몸 점 33개(소수 셋째 자리까지)와 얼굴 크기를 본뜬 시험용 점.
const POSE: number[][] = [
  [0.493, 0.133],
  [0.508, 0.115],
  [0.515, 0.116],
  [0.525, 0.117],
  [0.479, 0.113],
  [0.47, 0.112],
  [0.463, 0.112],
  [0.533, 0.122],
  [0.45, 0.117],
  [0.51, 0.151],
  [0.477, 0.146],
  [0.601, 0.223, -0.1, 1],
  [0.387, 0.223, -0.1, 1],
  [0.616, 0.368],
  [0.371, 0.363],
  [0.637, 0.489],
  [0.354, 0.489],
  [0.638, 0.529],
  [0.349, 0.527],
  [0.629, 0.53],
  [0.356, 0.529],
  [0.623, 0.517],
  [0.364, 0.514],
  [0.565, 0.472],
  [0.435, 0.471],
  [0.534, 0.685],
  [0.449, 0.683],
  [0.527, 0.877],
  [0.468, 0.873],
  [0.52, 0.895],
  [0.477, 0.889],
  [0.518, 0.945],
  [0.471, 0.943],
];

function faceFixture(): number[][] {
  // 얼굴 윤곽을 타원 위 478점으로 두고 눈꼬리 넷만 실제 자리에 둔다.
  const face: number[][] = [];
  for (let i = 0; i < 478; i += 1) {
    const angle = (i / 478) * Math.PI * 2;
    face.push([0.492 + 0.049 * Math.cos(angle), 0.127 + 0.043 * Math.sin(angle), 0]);
  }
  face[33] = [0.46, 0.112, 0];
  face[133] = [0.479, 0.114, 0];
  face[362] = [0.505, 0.114, 0];
  face[263] = [0.524, 0.112, 0];
  return face;
}

const LANDMARKS: TwinLandmarks = {
  image: { width: 900, height: 1205 },
  face: faceFixture(),
  pose: POSE,
};

const GRID = { cols: 24, rows: 32 };

const params = (patch: Partial<TwinParams>): TwinParams => ({ ...DEFAULT_TWIN_PARAMS, ...patch });

/** 막대 셋과 늘려 맞추기 둘을 양 끝값으로 짝지은 모든 조합 */
function extremeParams(preset: BodyPreset): TwinParams[] {
  const out: TwinParams[] = [];
  const ends = (key: keyof typeof TWIN_PARAM_RANGES) => [
    TWIN_PARAM_RANGES[key].min,
    TWIN_PARAM_RANGES[key].max,
  ];
  for (const faceWidth of ends("faceWidth"))
    for (const eyeSize of ends("eyeSize"))
      for (const shoulderWidth of ends("shoulderWidth"))
        for (const stretchX of ends("stretchX"))
          for (const stretchY of ends("stretchY"))
            out.push({
              faceWidth,
              eyeSize,
              bodyPreset: preset,
              shoulderWidth,
              stretchX,
              stretchY,
              heightCm: DEFAULT_TWIN_PARAMS.heightCm,
            });
  return out;
}

/** 삼각형마다 꼭짓점 순서의 방향(부호 있는 넓이)이 사진에서와 같은지 */
function trianglesKeepOrientation(mesh: TwinMesh): boolean {
  const area = (points: TwinMesh["positions"], a: number, b: number, c: number) => {
    const p = points[a]!;
    const q = points[b]!;
    const r = points[c]!;
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!];
    const before = area(mesh.textures, a, b, c);
    const after = area(mesh.positions, a, b, c);
    if (!(before > 0 && after > 0)) return false;
  }
  return true;
}

/** 줄마다 x 가 왼쪽에서 오른쪽으로, 칸마다 y 가 위에서 아래로 커지는지 */
function vertexOrderKept(mesh: TwinMesh): boolean {
  const stride = mesh.cols + 1;
  for (let r = 0; r <= mesh.rows; r += 1) {
    for (let c = 0; c <= mesh.cols; c += 1) {
      const p = mesh.positions[r * stride + c]!;
      if (c > 0 && !(p.x > mesh.positions[r * stride + c - 1]!.x)) return false;
      if (r > 0 && !(p.y > mesh.positions[(r - 1) * stride + c]!.y)) return false;
    }
  }
  return true;
}

const dist = (pose: number[][], a: number, b: number) =>
  Math.hypot(
    (pose[a]![0]! - pose[b]![0]!) * LANDMARKS.image.width,
    (pose[a]![1]! - pose[b]![1]!) * LANDMARKS.image.height,
  );

describe("warpMesh 그물 모양", () => {
  it("격자 칸 수대로 꼭짓점과 삼각형이 생기고, 사진 자리는 0~1 을 고르게 나눈다", () => {
    const mesh = warpMesh(LANDMARKS, DEFAULT_TWIN_PARAMS, { cols: 4, rows: 6 });
    expect(mesh.textures).toHaveLength(5 * 7);
    expect(mesh.positions).toHaveLength(5 * 7);
    expect(mesh.indices).toHaveLength(4 * 6 * 6);
    expect(mesh.textures[0]).toEqual({ x: 0, y: 0 });
    expect(mesh.textures[4]).toEqual({ x: 1, y: 0 });
    expect(mesh.textures[5 * 7 - 1]).toEqual({ x: 1, y: 1 });
    expect(Math.max(...mesh.indices)).toBe(5 * 7 - 1);
  });

  it("격자 칸 수가 1 보다 작거나 숫자가 아니면 1 칸으로 본다", () => {
    for (const bad of [0, -3, Number.NaN, 0.5]) {
      const mesh = warpMesh(LANDMARKS, DEFAULT_TWIN_PARAMS, { cols: bad, rows: bad });
      expect(mesh.cols).toBe(1);
      expect(mesh.rows).toBe(1);
      expect(mesh.positions).toHaveLength(4);
    }
  });
});

describe("warpMesh 성질", () => {
  it("처음 값이면 어느 꼭짓점도 옮기지 않는다", () => {
    const mesh = warpMesh(LANDMARKS, DEFAULT_TWIN_PARAMS, GRID);
    expect(mesh.positions).toEqual(mesh.textures);
  });

  it("칩 여섯 모두 막대 끝값 조합에서 꼭짓점 순서와 삼각형 방향이 그대로다", () => {
    for (const preset of BODY_PRESETS) {
      const broken = extremeParams(preset).filter((p) => {
        const mesh = warpMesh(LANDMARKS, p, GRID);
        return !vertexOrderKept(mesh) || !trianglesKeepOrientation(mesh);
      });
      expect(broken).toEqual([]);
    }
  });

  it("촘촘한 격자에서도 막대 끝값 조합의 삼각형이 뒤집히지 않는다", () => {
    for (const preset of ["athletic", "relaxed", "slim"] as const) {
      for (const p of extremeParams(preset).filter((_, i) => i % 4 === 0)) {
        expect(trianglesKeepOrientation(warpMesh(LANDMARKS, p, { cols: 90, rows: 120 }))).toBe(
          true,
        );
      }
    }
  });

  it("범위 밖 막대 값은 끝값으로 잘린 값과 같은 그물을 낸다", () => {
    const over = params({
      faceWidth: 400,
      eyeSize: -400,
      shoulderWidth: 250,
      stretchX: 300,
      stretchY: 10,
    });
    const clamped = params({
      faceWidth: 100,
      eyeSize: -100,
      shoulderWidth: 100,
      stretchX: 115,
      stretchY: 90,
    });
    expect(warpMesh(LANDMARKS, over, GRID)).toEqual(warpMesh(LANDMARKS, clamped, GRID));
  });

  it("몸과 얼굴에서 먼 사진 귀퉁이는 막대와 칩으로 움직이지 않는다", () => {
    const mesh = warpMesh(
      LANDMARKS,
      params({ faceWidth: 100, eyeSize: 100, shoulderWidth: 100, bodyPreset: "relaxed" }),
      GRID,
    );
    expect(mesh.positions[0]).toEqual({ x: 0, y: 0 });
    expect(mesh.positions[GRID.cols]).toEqual({ x: 1, y: 0 });
  });

  it("얼굴 점이나 몸 점이 비어도 NaN 없이 늘려 맞추기만 건다", () => {
    const empty: TwinLandmarks = { image: LANDMARKS.image, face: [], pose: [] };
    const mesh = warpMesh(empty, params({ faceWidth: 100, shoulderWidth: 100, stretchX: 110 }), GRID);
    for (const p of mesh.positions) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
    expect(trianglesKeepOrientation(mesh)).toBe(true);
  });
});

describe("warpPose 몸 점 변형", () => {
  it("처음 값이면 몸 점이 그대로다", () => {
    expect(warpPose(LANDMARKS, DEFAULT_TWIN_PARAMS)).toEqual(POSE);
  });

  it("x, y 만 바꾸고 셋째 값부터는 그대로 둔다", () => {
    const moved = warpPose(LANDMARKS, params({ shoulderWidth: 100, stretchX: 110 }));
    expect(moved).toHaveLength(33);
    expect(moved[11]!.slice(2)).toEqual([-0.1, 1]);
    expect(moved[11]![0]).not.toBe(POSE[11]![0]);
  });

  it("어깨 폭 막대를 올리면 어깨 사이가 넓어지고, 내리면 좁아진다", () => {
    const before = dist(POSE, 11, 12);
    expect(dist(warpPose(LANDMARKS, params({ shoulderWidth: 100 })), 11, 12)).toBeGreaterThan(before);
    expect(dist(warpPose(LANDMARKS, params({ shoulderWidth: -100 })), 11, 12)).toBeLessThan(before);
  });

  it("좌우 110% 는 어깨 사이를 1.1배로 늘리고 위아래 자리는 그대로 둔다", () => {
    const moved = warpPose(LANDMARKS, params({ stretchX: 110 }));
    expect(dist(moved, 11, 12) / dist(POSE, 11, 12)).toBeCloseTo(1.1, 9);
    expect(moved[11]![1]).toBe(POSE[11]![1]);
  });

  it("위아래를 늘리고 줄여도 발목 높이는 그대로라 발이 바닥에서 뜨지 않는다", () => {
    const ankleY = (POSE[27]![1]! + POSE[28]![1]!) / 2;
    for (const stretchY of [90, 108]) {
      const moved = warpPose(LANDMARKS, params({ stretchY }));
      expect((moved[27]![1]! + moved[28]![1]!) / 2).toBeCloseTo(ankleY, 9);
    }
    const taller = warpPose(LANDMARKS, params({ stretchY: 108 }));
    expect(taller[0]![1]).toBeLessThan(POSE[0]![1]!);
  });

  it("처음 체형이 아닌 칩 다섯은 저마다 몸 점을 옮긴다", () => {
    for (const preset of BODY_PRESETS) {
      const moved = warpPose(LANDMARKS, params({ bodyPreset: preset }));
      if (preset === "original") expect(moved).toEqual(POSE);
      else expect(moved).not.toEqual(POSE);
    }
  });

  it("탄탄한 체형은 어깨가, 곡선 체형은 골반이 처음 체형보다 넓다", () => {
    expect(dist(warpPose(LANDMARKS, params({ bodyPreset: "athletic" })), 11, 12)).toBeGreaterThan(
      dist(POSE, 11, 12),
    );
    expect(dist(warpPose(LANDMARKS, params({ bodyPreset: "curvy" })), 23, 24)).toBeGreaterThan(
      dist(POSE, 23, 24),
    );
  });
});

describe("warpBox", () => {
  const withParams = (patch: Partial<TwinParams>): TwinParams => ({
    ...DEFAULT_TWIN_PARAMS,
    ...patch,
  });
  // 하린 점 기준 아우터(어깨 위부터 골반 아래)와 레깅스(골반부터 발목 아래) 자리
  const OUTER = { x: 0.3, y: 0.19, width: 0.4, height: 0.32 };
  const LEGS = { x: 0.39, y: 0.45, width: 0.22, height: 0.48 };

  it("처음 값이면 상자가 그대로다", () => {
    expect(warpBox(LANDMARKS, DEFAULT_TWIN_PARAMS, OUTER)).toEqual(OUTER);
    expect(warpBox(LANDMARKS, DEFAULT_TWIN_PARAMS, LEGS)).toEqual(LEGS);
  });

  it("어깨 폭을 줄여도 아우터와 레깅스 상자가 원래 폭보다 좁아지지 않는다", () => {
    const p = withParams({ shoulderWidth: -100 });
    expect(warpBox(LANDMARKS, p, OUTER).width).toBeGreaterThanOrEqual(OUTER.width - 1e-9);
    expect(warpBox(LANDMARKS, p, LEGS).width).toBeGreaterThanOrEqual(LEGS.width - 1e-9);
  });

  it("어깨 폭을 늘리면 아우터 상자가 넓어진다", () => {
    expect(warpBox(LANDMARKS, withParams({ shoulderWidth: 100 }), OUTER).width).toBeGreaterThan(
      OUTER.width * 1.02,
    );
  });

  it("골반이 넓은 체형은 레깅스 상자가 넓어지고 높이는 그대로다", () => {
    for (const bodyPreset of ["curvy", "relaxed"] as const) {
      const moved = warpBox(LANDMARKS, withParams({ bodyPreset }), LEGS);
      expect(moved.width).toBeGreaterThan(LEGS.width * 1.02);
      expect(moved.height).toBeCloseTo(LEGS.height, 9);
    }
  });

  it("좌우, 위아래 늘리기는 상자 폭과 높이를 그 배율만큼 바꾼다", () => {
    const moved = warpBox(LANDMARKS, withParams({ stretchX: 90, stretchY: 108 }), LEGS);
    expect(moved.width).toBeCloseTo(LEGS.width * 0.9, 9);
    expect(moved.height).toBeCloseTo(LEGS.height * 1.08, 9);
  });

  it("어깨 폭을 늘리거나 어깨가 넓은 체형이면, 상자에 늘려 맞춘 옷의 어깨 자리가 트윈 어깨보다 안쪽에 남지 않는다", () => {
    for (const patch of [{ shoulderWidth: 100 }, { bodyPreset: "athletic" as const }]) {
      const p = withParams(patch);
      const moved = warpBox(LANDMARKS, p, OUTER);
      const warped = warpPose(LANDMARKS, p);
      for (const index of [11, 12]) {
        const x = POSE[index]![0]!;
        const u = (x - OUTER.x) / OUTER.width;
        const drawn = moved.x + u * moved.width;
        const body = warped[index]![0]!;
        // 오른쪽 어깨(11)는 옷이 더 바깥(오른쪽), 왼쪽 어깨(12)는 더 바깥(왼쪽)이어야 한다.
        if (index === 11) expect(drawn).toBeGreaterThanOrEqual(body - 1e-9);
        else expect(drawn).toBeLessThanOrEqual(body + 1e-9);
      }
    }
  });
});

describe("pointsOnMesh 그물 위 점 옮기기", () => {
  const FINE = { cols: 24, rows: 32, face: 96 };
  // 다리 항목 끝값과 곡선 체형, 늘려 맞추기를 함께 건 그물
  const bent = params({
    bodyPreset: "curvy",
    thighWidth: 100,
    calfWidth: -100,
    legLength: 100,
    stretchX: TWIN_PARAM_RANGES.stretchX.max,
  });
  const close = (a: TwinPoint, b: TwinPoint) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

  it("그물 꼭짓점이면 그 꼭짓점이 옮겨진 자리를 낸다", () => {
    const mesh = warpMesh(LANDMARKS, bent, FINE);
    const moved = pointsOnMesh(mesh, mesh.textures);
    const worst = Math.max(...moved.map((point, i) => close(point, mesh.positions[i]!)));
    expect(worst).toBeLessThan(1e-9);
  });

  it("처음 값 그물이면 칸 안 점과 그물 밖 점을 그대로 낸다", () => {
    const mesh = warpMesh(LANDMARKS, DEFAULT_TWIN_PARAMS, FINE);
    const points: TwinPoint[] = [];
    for (let i = 0; i <= 40; i += 1) {
      points.push({ x: -0.05 + i * 0.0277, y: 1.04 - i * 0.0271 });
    }
    const moved = pointsOnMesh(mesh, points);
    expect(Math.max(...moved.map((point, i) => close(point, points[i]!)))).toBeLessThan(1e-9);
  });

  it("칸 안 점은 그 칸 삼각형 세 꼭짓점의 옮긴 자리를 무게중심 좌표로 섞은 자리다", () => {
    const mesh = warpMesh(LANDMARKS, bent, GRID);
    const stride = mesh.cols + 1;
    // 허벅지 높이(32행 가운데 20행), 오른쪽 다리 칸(13열)의 위 삼각형과 아래 삼각형에서 한 점씩
    const row = 20;
    const col = 13;
    const tl = row * stride + col;
    const [x0, x1] = [mesh.textures[tl]!.x, mesh.textures[tl + 1]!.x];
    const [y0, y1] = [mesh.textures[tl]!.y, mesh.textures[tl + stride]!.y];
    const at = (u: number, v: number) => ({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * v });
    const p = (index: number) => mesh.positions[index]!;
    const mix = (weights: readonly (readonly [number, number])[]) => ({
      x: weights.reduce((sum, [index, w]) => sum + p(index).x * w, 0),
      y: weights.reduce((sum, [index, w]) => sum + p(index).y * w, 0),
    });
    const [upper, lower] = pointsOnMesh(mesh, [at(0.7, 0.2), at(0.2, 0.7)]);
    // 위 삼각형: 왼쪽 위 1-u, 오른쪽 위 u-v, 오른쪽 아래 v
    const upperWant = mix([
      [tl, 0.3],
      [tl + 1, 0.5],
      [tl + stride + 1, 0.2],
    ]);
    // 아래 삼각형: 왼쪽 위 1-v, 왼쪽 아래 v-u, 오른쪽 아래 u
    const lowerWant = mix([
      [tl, 0.3],
      [tl + stride, 0.5],
      [tl + stride + 1, 0.2],
    ]);
    expect(close(upper!, upperWant)).toBeLessThan(1e-9);
    expect(close(lower!, lowerWant)).toBeLessThan(1e-9);
  });

  it("휜 그물 밖 점은 끝 칸 삼각형의 무게를 그대로 늘려 써, 가장자리에서 끊기지 않고 곧게 이어진다", () => {
    const mesh = warpMesh(LANDMARKS, bent, FINE);
    const xs = mesh.textures.map((point) => point.x);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    for (const y of [0.3, 0.62, 0.9]) {
      // 왼쪽 밖, 오른쪽 밖으로 같은 간격의 세 점과 가장자리 바로 안 점
      const [far, mid, edge, inside] = pointsOnMesh(mesh, [
        { x: left - 0.2, y },
        { x: left - 0.1, y },
        { x: left, y },
        { x: left + 1e-9, y },
      ]);
      expect(close(mid!, { x: (far!.x + edge!.x) / 2, y: (far!.y + edge!.y) / 2 })).toBeLessThan(1e-9);
      expect(close(edge!, inside!)).toBeLessThan(1e-6);
      // 가장자리에서 멈추지 않고 밖으로 나간다
      expect(edge!.x - far!.x).toBeGreaterThan(0.1);
      const [rEdge, rMid, rFar] = pointsOnMesh(mesh, [
        { x: right, y },
        { x: right + 0.1, y },
        { x: right + 0.2, y },
      ]);
      expect(close(rMid!, { x: (rEdge!.x + rFar!.x) / 2, y: (rEdge!.y + rFar!.y) / 2 })).toBeLessThan(1e-9);
      expect(rFar!.x - rEdge!.x).toBeGreaterThan(0.1);
    }
  });
});
