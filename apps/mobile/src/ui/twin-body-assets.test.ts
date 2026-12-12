/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BODY_PRESETS,
  DEFAULT_TWIN_PARAMS,
  TWIN_EDIT_PARTS,
  TWIN_PARAM_RANGES,
  warpFace,
  warpMesh,
  legLengthGrowth,
  warpPose,
  type TwinEditPartKey,
  type TwinLandmarks,
  type TwinMesh,
  type TwinParams,
  type TwinParamsNumberKey,
} from "@nuno/twin";
import { describe, expect, it } from "vitest";

// 앱에 넣은 트윈 사진의 몸 점이 체형 막대 변형에서 안전한지 본다. 트윈 여섯의 기본 사진과 헤어 칸 사진 전부다.
const TWINS = join(dirname(fileURLToPath(import.meta.url)), "../../assets/twins");

interface Body {
  name: string;
  landmarks: TwinLandmarks;
}

const BODIES: Body[] = readdirSync(TWINS)
  .sort()
  .flatMap((twin) => {
    const hairDir = join(TWINS, twin, "hair");
    const hairs = existsSync(hairDir)
      ? readdirSync(hairDir)
          .sort()
          .map((hair) => join("hair", hair))
      : [];
    return ["", ...hairs].flatMap((sub) => {
      const file = join(TWINS, twin, sub, "landmarks.json");
      if (!existsSync(file)) return [];
      return [
        {
          name: join(twin, sub),
          landmarks: JSON.parse(readFileSync(file, "utf8")) as TwinLandmarks,
        },
      ];
    });
  });

/** 몸 그물 접힘을 볼 격자 */
const GRID = { cols: 24, rows: 32 };
/** 앱이 그리는 격자. 얼굴 둘레에 잔 격자를 더한다(twin-figure-canvas.tsx) */
const APP_GRID = { cols: 24, rows: 32, face: 96 };
/** 눌림을 볼 잔 격자. 사진 900 화소 폭을 5화소 칸으로 나눈다. */
const FINE_GRID = { cols: 180, rows: 64 };

const BODY_KEYS: TwinParamsNumberKey[] = (
  TWIN_EDIT_PARTS.find((part) => part.key === "body")?.items ?? []
).flatMap((item) => (item.control === "slider" ? [item.key] : []));
const FACE_KEYS: TwinParamsNumberKey[] = (["face", "eyes", "nose", "mouth"] as TwinEditPartKey[]).flatMap(
  (part) =>
    (TWIN_EDIT_PARTS.find((entry) => entry.key === part)?.items ?? []).flatMap((item) =>
      item.control === "slider" ? [item.key] : [],
    ),
);
/** 몸통 띠와 다리 항목. 팔 굵기를 바꾸지 않는 항목이다. */
const NOT_ARM_KEYS = BODY_KEYS.filter((key) => key !== "armWidth");

const withValues = (keys: readonly TwinParamsNumberKey[], value: number): TwinParams => ({
  ...DEFAULT_TWIN_PARAMS,
  ...Object.fromEntries(keys.map((key) => [key, value])),
});

interface Px {
  x: number;
  y: number;
}

/** 몸 점 번호. 사진 왼쪽에 보이는 몸이 짝수 번호다. */
const POSE = {
  shoulder: [11, 12],
  elbow: [13, 14],
  wrist: [15, 16],
  hip: [23, 24],
  knee: [25, 26],
  ankle: [27, 28],
};

function pose(body: Body, index: number): Px {
  const { width, height } = body.landmarks.image;
  const point = body.landmarks.pose[index]!;
  return { x: point[0]! * width, y: point[1]! * height };
}

const mean = (a: number, b: number) => (a + b) / 2;

/** 계획 표의 높이선(화소). 턱은 얼굴 점 가장 아래, 겨드랑이와 허리는 어깨에서 골반까지 25%, 60% 다. */
function levels(body: Body) {
  const { height } = body.landmarks.image;
  const chin = Math.max(...body.landmarks.face.map((point) => point[1]! * height));
  const shoulder = mean(pose(body, 11).y, pose(body, 12).y);
  const hip = mean(pose(body, 23).y, pose(body, 24).y);
  const knee = mean(pose(body, 25).y, pose(body, 26).y);
  const ankle = mean(pose(body, 27).y, pose(body, 28).y);
  const hands = POSE.wrist.map((wrist, side) => {
    const w = pose(body, wrist);
    const e = pose(body, POSE.elbow[side]!);
    return w.y + (w.y - e.y) * ARM_END;
  });
  return {
    chin: Math.min(chin, shoulder),
    shoulder,
    armpit: shoulder + (hip - shoulder) * 0.25,
    waist: shoulder + (hip - shoulder) * 0.6,
    hip,
    midThigh: hip + (knee - hip) * 0.5,
    knee,
    ankle,
    hand: Math.max(...hands),
  };
}

/** 사진 화소 자리 점들을 몸 점 뒤에 붙여 같은 변형으로 옮긴 자리(화소) */
function warpPoints(body: Body, params: TwinParams, points: readonly Px[]): Px[] {
  const { width, height } = body.landmarks.image;
  const landmarks: TwinLandmarks = {
    ...body.landmarks,
    pose: [...body.landmarks.pose, ...points.map((p) => [p.x / width, p.y / height])],
  };
  return warpPose(landmarks, params)
    .slice(body.landmarks.pose.length)
    .map((point) => ({ x: point[0]! * width, y: point[1]! * height }));
}

/** 손끝 자리: 손목 아래로 팔꿈치에서 손목까지 길이의 이만큼(마스크 실측 0.58~0.69 배) */
const FINGERTIP = 0.7;
/** 팔 띠가 끝나는 자리: 손끝 아래로 팔 반폭쯤 더 내려간 곳 */
const ARM_END = 0.9;

function fingertip(body: Body, side: number): Px {
  const wrist = pose(body, POSE.wrist[side]!);
  const elbow = pose(body, POSE.elbow[side]!);
  return {
    x: wrist.x + (wrist.x - elbow.x) * FINGERTIP,
    y: wrist.y + (wrist.y - elbow.y) * FINGERTIP,
  };
}

/** 어깨에서 팔꿈치, 손목, 손끝으로 이은 팔 축의 그 높이 x */
function armX(body: Body, side: number, y: number): number | null {
  const chain = [
    ...[POSE.shoulder[side]!, POSE.elbow[side]!, POSE.wrist[side]!].map((i) => pose(body, i)),
    fingertip(body, side),
  ];
  for (let i = 1; i < chain.length; i += 1) {
    const a = chain[i - 1]!;
    const b = chain[i]!;
    if (y >= a.y && y <= b.y) return a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
  }
  return null;
}

/** 삼각형마다 꼭짓점 순서의 방향이 사진에서와 같은지 */
function trianglesKeepOrientation(mesh: TwinMesh): boolean {
  const area = (points: TwinMesh["positions"], a: number, b: number, c: number) => {
    const p = points[a]!;
    const q = points[b]!;
    const r = points[c]!;
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const [a, b, c] = [mesh.indices[i]!, mesh.indices[i + 1]!, mesh.indices[i + 2]!];
    if (!(area(mesh.textures, a, b, c) > 0 && area(mesh.positions, a, b, c) > 0)) return false;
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

/** 그물 칸 가로 폭이 사진에서보다 가장 많이 줄어든 비율 */
function narrowestColumn(mesh: TwinMesh): number {
  const stride = mesh.cols + 1;
  let narrowest = Infinity;
  for (let r = 0; r <= mesh.rows; r += 1) {
    for (let c = 1; c <= mesh.cols; c += 1) {
      const i = r * stride + c;
      const before = mesh.textures[i]!.x - mesh.textures[i - 1]!.x;
      narrowest = Math.min(narrowest, (mesh.positions[i]!.x - mesh.positions[i - 1]!.x) / before);
    }
  }
  return narrowest;
}

/** 씨앗을 고정한 의사 난수. 시험이 돌 때마다 같은 조합을 본다. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe("트윈 사진 몸 점", () => {
  it("트윈 여섯의 기본 사진과 헤어 칸 사진 마흔둘, 모두 마흔여덟 벌이고 체형 막대는 일곱이다", () => {
    expect(BODIES).toHaveLength(48);
    expect(BODY_KEYS).toEqual([
      "shoulderWidth",
      "waistWidth",
      "hipWidth",
      "thighWidth",
      "calfWidth",
      "armWidth",
      "legLength",
    ]);
  });
});

describe("체형 변형의 팔", () => {
  const cases: [string, TwinParams][] = [
    ...BODY_PRESETS.filter((preset) => preset !== "original").map(
      (preset): [string, TwinParams] => [preset, { ...DEFAULT_TWIN_PARAMS, bodyPreset: preset }],
    ),
    ...NOT_ARM_KEYS.flatMap((key) =>
      [-100, 100].map((value): [string, TwinParams] => [
        `${key} ${value}`,
        withValues([key], value),
      ]),
    ),
    ["몸통과 다리 모두 최대", withValues(NOT_ARM_KEYS, 100)],
    ["몸통과 다리 모두 최소", withValues(NOT_ARM_KEYS, -100)],
  ];

  it("팔 굵기 밖의 칩과 막대를 끝값으로 밀어도 겨드랑이에서 손끝까지 같은 높이 팔 안쪽과 바깥 가장자리는 가로로 1화소 안에서 같이 움직인다", () => {
    const failures: string[] = [];
    for (const body of BODIES) {
      const line = levels(body);
      const half = Math.abs(pose(body, 11).x - pose(body, 12).x) / 2;
      // 팔 굵기(약 0.48S)보다 조금 안쪽 두 점
      const edge = 0.2 * half;
      const points: Px[] = [];
      for (const side of [0, 1]) {
        const tip = fingertip(body, side);
        for (let i = 0; i <= 10; i += 1) {
          const y = line.armpit + ((tip.y - line.armpit) * i) / 10;
          const x = armX(body, side, y);
          if (x === null) continue;
          points.push({ x: x - edge, y }, { x: x + edge, y });
        }
      }
      for (const [label, params] of cases) {
        const moved = warpPoints(body, params, points);
        for (let i = 0; i < points.length; i += 2) {
          const inner = moved[i]!.x - points[i]!.x;
          const outer = moved[i + 1]!.x - points[i + 1]!.x;
          if (Math.abs(inner - outer) > 1) {
            failures.push(
              `${body.name} ${label} y=${points[i]!.y.toFixed(0)} ${inner.toFixed(2)} 대 ${outer.toFixed(2)}`,
            );
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("칩과 막대를 끝값으로 밀어도 팔은 팔꿈치에서 꺾이지 않고 곧게 움직인다", () => {
    const failures: string[] = [];
    const all: [string, TwinParams][] = [
      ...cases,
      ...[-100, 100].map((value): [string, TwinParams] => [`armWidth ${value}`, withValues(["armWidth"], value)]),
    ];
    for (const body of BODIES) {
      const line = levels(body);
      for (const side of [0, 1]) {
        const elbow = pose(body, POSE.elbow[side]!);
        const wrist = pose(body, POSE.wrist[side]!);
        const topX = armX(body, side, line.armpit);
        if (topX === null) continue;
        // 겨드랑이 높이 팔 축, 팔꿈치, 손목
        const points: Px[] = [{ x: topX, y: line.armpit }, elbow, wrist];
        for (const [label, params] of all) {
          const moved = warpPoints(body, params, points);
          const [top, mid, bottom] = moved.map((p, i) => p.x - points[i]!.x);
          const t = (elbow.y - line.armpit) / (wrist.y - line.armpit);
          const straight = top! + (bottom! - top!) * t;
          if (Math.abs(mid! - straight) > 1) {
            failures.push(`${body.name} ${label} ${side} 팔꿈치 ${mid!.toFixed(2)} 곧은 자리 ${straight.toFixed(2)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("체형 막대의 영향 범위", () => {
  it("막대마다 자기 높이 띠 밖에서는 몸 가운데 그물과 팔 밖 몸 점이 움직이지 않는다", () => {
    // 팔은 어깨에서 손끝까지 곧게 함께 움직이므로 띠 밖에서도 움직일 수 있다. 팔 점(13~22)은 따로 본다.
    const BODY_POINTS = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
    const failures: string[] = [];
    for (const body of BODIES) {
      const line = levels(body);
      const { width, height } = body.landmarks.image;
      const cx = mean(mean(pose(body, 11).x, pose(body, 12).x), mean(pose(body, 23).x, pose(body, 24).x));
      const half = Math.abs(pose(body, 11).x - pose(body, 12).x) / 2;
      const shoulderTop = Math.min(pose(body, 11).y, pose(body, 12).y);
      const bands: Record<string, [number, number]> = {
        shoulderWidth: [line.chin, line.waist],
        waistWidth: [line.armpit, line.hip],
        hipWidth: [line.waist, line.midThigh],
        thighWidth: [line.hip, line.knee],
        calfWidth: [line.knee, line.ankle],
        armWidth: [shoulderTop, line.hand],
        legLength: [-Infinity, line.ankle],
      };
      for (const key of BODY_KEYS) {
        const [low, high] = bands[key]!;
        const outside = (y: number) => !(y > low && y < high);
        for (const value of [-100, 100]) {
          const params = withValues([key], value);
          const mesh = warpMesh(body.landmarks, params, GRID);
          mesh.textures.forEach((texture, index) => {
            const y = texture.y * height;
            if (!outside(y) || Math.abs(texture.x * width - cx) > 0.4 * half) return;
            const p = mesh.positions[index]!;
            const moved = Math.hypot((p.x - texture.x) * width, (p.y - texture.y) * height);
            if (moved > 1e-6) failures.push(`${body.name} ${key} ${value} 가운데 y=${y.toFixed(0)} ${moved.toFixed(3)}`);
          });
          const warped = warpPose(body.landmarks, params);
          for (const i of BODY_POINTS) {
            const before = pose(body, i);
            if (!outside(before.y)) continue;
            const moved = Math.hypot(
              warped[i]![0]! * width - before.x,
              warped[i]![1]! * height - before.y,
            );
            if (moved > 1e-6) failures.push(`${body.name} ${key} ${value} 점 ${i} ${moved.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  });

  it("다리 길이 밖의 체형 막대와 칩은 얼굴 점을 움직이지 않는다", () => {
    const failures: string[] = [];
    for (const body of BODIES) {
      const cases: TwinParams[] = [
        ...BODY_PRESETS.map((bodyPreset) => ({
          ...withValues(
            BODY_KEYS.filter((key) => key !== "legLength"),
            100,
          ),
          bodyPreset,
        })),
        withValues(
          BODY_KEYS.filter((key) => key !== "legLength"),
          -100,
        ),
      ];
      for (const params of cases) {
        const moved = warpFace(body.landmarks, params);
        const same = moved.every(
          (point, i) =>
            point[0] === body.landmarks.face[i]![0] && point[1] === body.landmarks.face[i]![1],
        );
        if (!same) failures.push(`${body.name} ${params.bodyPreset}`);
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("다리 길이", () => {
  it("발목 아래는 그대로, 골반 위 몸과 손끝까지 팔은 모양 그대로 옮겨지고, 골반에서 발목까지는 막대 끝에서 6% 바뀐다", () => {
    const failures: string[] = [];
    // 얼굴, 어깨, 팔꿈치, 손목, 손가락(17~22), 골반 점
    const above = [0, 2, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
    for (const body of BODIES) {
      const line = levels(body);
      const { width, height } = body.landmarks.image;
      for (const value of [-100, 100]) {
        const moved = warpPose(body.landmarks, withValues(["legLength"], value));
        const at = (i: number) => ({ x: moved[i]![0]! * width, y: moved[i]![1]! * height });
        const dy0 = at(0).y - pose(body, 0).y;
        for (const i of above) {
          const dx = at(i).x - pose(body, i).x;
          const dy = at(i).y - pose(body, i).y;
          if (Math.abs(dx) > 1e-6 || Math.abs(dy - dy0) > 1)
            failures.push(`${body.name} ${value} 점 ${i}`);
        }
        for (const i of [29, 30, 31, 32]) {
          if (Math.abs(at(i).y - pose(body, i).y) > 1e-6)
            failures.push(`${body.name} ${value} 발 ${i}`);
        }
        for (const i of [27, 28]) {
          if (Math.abs(at(i).y - pose(body, i).y) > 1)
            failures.push(`${body.name} ${value} 발목 ${i}`);
        }
        const hipY = mean(at(23).y, at(24).y);
        const ankleY = mean(at(27).y, at(28).y);
        // 골반 위 몸이 올라간 양은 무대와 정면 사진이 「다리 길이」 몫으로 비워 둔 위 여백 안이다.
        if (-dy0 > (legLengthGrowth(value) - 1) * line.ankle + 1e-6) {
          failures.push(`${body.name} ${value} 머리 위 여백 넘침 ${(-dy0).toFixed(1)}`);
        }
        const ratio = (ankleY - hipY) / (line.ankle - line.hip);
        if (Math.abs(ratio - (1 + 0.06 * Math.sign(value))) > 0.005) {
          failures.push(`${body.name} ${value} 길이 비율 ${ratio.toFixed(4)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("체형 막대 그물 접힘", () => {
  it("마흔여덟 벌 모두 체형 끝값 조합에서 삼각형이 뒤집히지 않고 꼭짓점 줄 순서가 그대로이며, 5화소 칸이 원래 폭의 0.3배 아래로 눌리지 않는다", () => {
    const random = seeded(2026_12_12);
    const randomParams = (): TwinParams => ({
      ...DEFAULT_TWIN_PARAMS,
      bodyPreset: BODY_PRESETS[Math.floor(random() * BODY_PRESETS.length)]!,
      ...Object.fromEntries(BODY_KEYS.map((key) => [key, Math.round(random() * 200 - 100)])),
    });
    const failures: string[] = [];
    for (const body of BODIES) {
      const cases: [string, TwinParams][] = [
        ["모두 최소", withValues(BODY_KEYS, -100)],
        ["모두 최대", withValues(BODY_KEYS, 100)],
        ...BODY_KEYS.flatMap((key) =>
          [-100, 100].map((value): [string, TwinParams] => [
            `${key} ${value}`,
            withValues([key], value),
          ]),
        ),
        ...BODY_PRESETS.flatMap((bodyPreset) =>
          [-100, 100].map((value): [string, TwinParams] => [
            `${bodyPreset} ${value}`,
            { ...withValues(BODY_KEYS, value), bodyPreset },
          ]),
        ),
        ...Array.from({ length: 6 }, (_, i): [string, TwinParams] => [
          `무작위 ${i}`,
          randomParams(),
        ]),
      ];
      for (const [label, params] of cases) {
        const mesh = warpMesh(body.landmarks, params, GRID);
        if (!trianglesKeepOrientation(mesh) || !vertexOrderKept(mesh))
          failures.push(`${body.name} ${label}`);
        const squeeze = narrowestColumn(warpMesh(body.landmarks, params, FINE_GRID));
        if (squeeze < 0.3) failures.push(`${body.name} ${label} 눌림 ${squeeze.toFixed(3)}`);
      }
    }
    expect(failures).toEqual([]);
  }, 30_000);

  it("얼굴 항목 끝값과 좌우, 위아래 늘리기 끝값을 체형 끝값과 섞어도 앱 격자(얼굴 둘레 잔 격자 포함)의 삼각형이 뒤집히지 않는다", () => {
    const ends = (key: keyof typeof TWIN_PARAM_RANGES) => [
      TWIN_PARAM_RANGES[key].min,
      TWIN_PARAM_RANGES[key].max,
    ];
    expect(FACE_KEYS).toHaveLength(19);
    const failures: string[] = [];
    BODIES.forEach((body, index) => {
      // 사진마다 칩을 돌려 가며 고른다. 칩 여섯 모두 여러 사진에 걸린다.
      const bodyPreset = BODY_PRESETS[index % BODY_PRESETS.length]!;
      for (const face of [-100, 100])
        for (const bodyValue of [-100, 100])
          for (const stretchX of ends("stretchX"))
            for (const stretchY of ends("stretchY")) {
              const params: TwinParams = {
                ...withValues(FACE_KEYS, face),
                ...Object.fromEntries(BODY_KEYS.map((key) => [key, bodyValue])),
                bodyPreset,
                stretchX,
                stretchY,
              };
              const mesh = warpMesh(body.landmarks, params, APP_GRID);
              if (!trianglesKeepOrientation(mesh) || !vertexOrderKept(mesh)) {
                failures.push(
                  `${body.name} ${bodyPreset} 얼굴 ${face} 체형 ${bodyValue} 가로 ${stretchX} 세로 ${stretchY}`,
                );
              }
            }
    });
    expect(failures).toEqual([]);
  }, 60_000);
});
