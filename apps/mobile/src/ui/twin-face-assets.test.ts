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
  type TwinEditPartKey,
  type TwinLandmarks,
  type TwinMesh,
  type TwinParams,
  type TwinParamsNumberKey,
} from "@nuno/twin";
import { describe, expect, it } from "vitest";

// 앱에 넣은 트윈 사진의 얼굴 점이 얼굴 막대 변형에서 안전한지 본다. 트윈 여섯의 기본 사진과 헤어 칸 사진 전부다.
const TWINS = join(dirname(fileURLToPath(import.meta.url)), "../../assets/twins");

interface Face {
  name: string;
  landmarks: TwinLandmarks;
}

const FACES: Face[] = readdirSync(TWINS)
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

/** 화면의 얼굴 맞추기와 같은 격자 */
const GRID = { cols: 24, rows: 32, face: 96 };

const FACE_PARTS: TwinEditPartKey[] = ["face", "eyes", "nose", "mouth"];
const keysOf = (part: TwinEditPartKey): TwinParamsNumberKey[] =>
  (TWIN_EDIT_PARTS.find((entry) => entry.key === part)?.items ?? []).flatMap((item) =>
    item.control === "slider" ? [item.key] : [],
  );
const FACE_KEYS = FACE_PARTS.flatMap(keysOf);

const withValues = (keys: readonly TwinParamsNumberKey[], value: number): TwinParams => ({
  ...DEFAULT_TWIN_PARAMS,
  ...Object.fromEntries(keys.map((key) => [key, value])),
});

// Face Mesh 점 번호
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const EYEBROWS = [
  70, 63, 105, 66, 107, 46, 53, 52, 65, 55, 300, 293, 334, 296, 336, 276, 283, 282, 295, 285,
];
const NOSE_BRIDGE = [6, 168];
const MIDLINE = [1, 2, 13, 14, 17, 152];
const EYE_POINTS = [33, 133, 159, 145, 263, 362, 386, 374];
const NOSE_POINTS = [1, 2, 4, 64, 294];
const MOUTH_POINTS = [0, 13, 14, 17, 61, 291];

/** 얼굴 점 하나가 옮겨 간 거리(화소) */
function moved(face: Face, params: TwinParams, indices: readonly number[]): number {
  const { width, height } = face.landmarks.image;
  const after = warpFace(face.landmarks, params);
  return Math.max(
    ...indices.map((i) => {
      const p = face.landmarks.face[i]!;
      const q = after[i]!;
      return Math.hypot((q[0]! - p[0]!) * width, (q[1]! - p[1]!) * height);
    }),
  );
}

function distance(face: Face, points: number[][], a: number, b: number): number {
  const { width, height } = face.landmarks.image;
  return Math.hypot(
    (points[a]![0]! - points[b]![0]!) * width,
    (points[a]![1]! - points[b]![1]!) * height,
  );
}

/** 얼굴 윤곽을 그 둘레 상자 가운데에서 scale 배로 키운 다각형 안에 점이 있는지 */
function insideScaledOval(face: Face, scale: number) {
  const { width, height } = face.landmarks.image;
  const ring = FACE_OVAL.map((i) => ({
    x: face.landmarks.face[i]![0]! * width,
    y: face.landmarks.face[i]![1]! * height,
  }));
  const cx = (Math.min(...ring.map((p) => p.x)) + Math.max(...ring.map((p) => p.x))) / 2;
  const cy = (Math.min(...ring.map((p) => p.y)) + Math.max(...ring.map((p) => p.y))) / 2;
  const polygon = ring.map((p) => ({ x: cx + (p.x - cx) * scale, y: cy + (p.y - cy) * scale }));
  return (x: number, y: number): boolean => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
      const p = polygon[i]!;
      const q = polygon[j]!;
      if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x)
        inside = !inside;
    }
    return inside;
  };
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

/** 씨앗을 고정한 의사 난수. 시험이 돌 때마다 같은 조합을 본다. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe("트윈 사진 얼굴 점", () => {
  it("트윈 여섯의 기본 사진과 헤어 칸 사진 마흔둘, 모두 마흔여덟 벌이다", () => {
    expect(FACES).toHaveLength(48);
    expect(FACE_KEYS).toHaveLength(19);
  });

  it("얼굴 막대가 모두 처음 값이면 얼굴 점과 그물이 그대로다", () => {
    for (const face of FACES) {
      expect(warpFace(face.landmarks, DEFAULT_TWIN_PARAMS)).toEqual(face.landmarks.face);
      const mesh = warpMesh(face.landmarks, DEFAULT_TWIN_PARAMS, GRID);
      expect(mesh.positions).toEqual(mesh.textures);
    }
  });
});

describe("얼굴 막대의 영향 범위", () => {
  it("얼굴 막대를 모두 끝까지 밀어도 얼굴 윤곽 1.45배 밖의 그물 꼭짓점은 움직이지 않는다", () => {
    const failures: string[] = [];
    for (const face of FACES) {
      const inside = insideScaledOval(face, 1.45);
      const { width, height } = face.landmarks.image;
      for (const value of [100, -100]) {
        const mesh = warpMesh(face.landmarks, withValues(FACE_KEYS, value), GRID);
        const count = mesh.positions.filter((q, i) => {
          const p = mesh.textures[i]!;
          if (inside(p.x * width, p.y * height)) return false;
          return Math.hypot((q.x - p.x) * width, (q.y - p.y) * height) > 1e-9;
        }).length;
        if (count > 0) failures.push(`${face.name} ${value}: ${count}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("얼굴 폭을 밀면 윤곽이 움직이고 코와 입 가운데는 1화소 넘게 움직이지 않는다", () => {
    const failures: string[] = [];
    for (const face of FACES) {
      const before = face.landmarks.face as number[][];
      for (const value of [100, -100]) {
        const params = { ...DEFAULT_TWIN_PARAMS, faceWidth: value };
        const after = warpFace(face.landmarks, params);
        const cheeks = distance(face, after, 234, 454) - distance(face, before, 234, 454);
        const pupils = distance(face, after, 468, 473) - distance(face, before, 468, 473);
        const midline = moved(face, params, MIDLINE);
        const ok =
          Math.abs(cheeks) > 2 &&
          Math.sign(cheeks) === Math.sign(value) &&
          Math.abs(pupils) < Math.abs(cheeks) / 2 &&
          midline <= 1;
        if (!ok)
          failures.push(
            `${face.name} ${value}: 윤곽 ${cheeks}, 눈동자 ${pupils}, 가운데 ${midline}`,
          );
      }
    }
    expect(failures).toEqual([]);
  });

  it("눈 크기를 밀어도 눈썹과 콧대는 1화소 넘게 움직이지 않는다", () => {
    const failures: string[] = [];
    for (const face of FACES) {
      for (const value of [100, -100]) {
        const params = { ...DEFAULT_TWIN_PARAMS, eyeSize: value };
        const eyes = moved(face, params, EYE_POINTS);
        const rest = moved(face, params, [...EYEBROWS, ...NOSE_BRIDGE]);
        if (!(eyes > 1 && rest <= 1))
          failures.push(`${face.name} ${value}: 눈 ${eyes}, 눈썹과 콧대 ${rest}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("눈, 코, 입 막대는 자기 부위를 움직이고 다른 두 부위는 0.5화소 넘게 움직이지 않는다", () => {
    const groups: [TwinEditPartKey, number[], number[]][] = [
      ["eyes", EYE_POINTS, [...NOSE_POINTS, ...MOUTH_POINTS]],
      ["nose", NOSE_POINTS, [...EYE_POINTS, ...MOUTH_POINTS]],
      ["mouth", MOUTH_POINTS, [...EYE_POINTS, 1, 4, 64, 294]],
    ];
    const failures: string[] = [];
    for (const face of FACES) {
      for (const [part, own, others] of groups) {
        for (const key of keysOf(part)) {
          for (const value of [100, -100]) {
            const params = { ...DEFAULT_TWIN_PARAMS, [key]: value };
            const self = moved(face, params, own);
            const rest = moved(face, params, others);
            if (!(self > 0.8 && rest <= 0.5)) {
              failures.push(`${face.name} ${key} ${value}: 자기 부위 ${self}, 다른 부위 ${rest}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("얼굴형 막대는 눈꼬리를 1화소 넘게 움직이지 않는다", () => {
    const failures: string[] = [];
    for (const face of FACES) {
      for (const key of keysOf("face")) {
        for (const value of [100, -100]) {
          const params = { ...DEFAULT_TWIN_PARAMS, [key]: value };
          const eyes = moved(face, params, [33, 133, 263, 362]);
          if (eyes > 1) failures.push(`${face.name} ${key} ${value}: ${eyes}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("얼굴 막대 그물 접힘", () => {
  it("마흔여덟 벌 모두 끝값을 섞은 조합에서 삼각형이 뒤집히지 않는다", () => {
    const random = seeded(20261210);
    const mixes: TwinParams[] = [withValues(FACE_KEYS, 100), withValues(FACE_KEYS, -100)];
    for (const part of FACE_PARTS) {
      mixes.push(withValues(keysOf(part), 100), withValues(keysOf(part), -100));
    }
    for (let i = 0; i < 6; i += 1) {
      mixes.push({
        ...DEFAULT_TWIN_PARAMS,
        ...Object.fromEntries(FACE_KEYS.map((key) => [key, random() < 0.5 ? -100 : 100])),
      });
    }
    const failures: string[] = [];
    for (const face of FACES) {
      mixes.forEach((params, index) => {
        if (!trianglesKeepOrientation(warpMesh(face.landmarks, params, GRID))) {
          failures.push(`${face.name} 조합 ${index}`);
        }
      });
    }
    expect(failures).toEqual([]);
    // 마흔여덟 벌마다 끝값 조합 열여섯 개의 그물을 만든다. CI 기계에서 8초 가까이 걸려 기본 제한 5초를 넘는다.
  }, 30_000);

  it("얼굴이 작은 트윈과 큰 트윈은 한 부위 안의 끝값 조합을 모두 돌아도 삼각형이 뒤집히지 않는다", () => {
    const failures: string[] = [];
    for (const face of FACES.filter((entry) => ["harin", "lulu"].includes(entry.name))) {
      for (const part of FACE_PARTS) {
        const keys = keysOf(part);
        for (let mask = 0; mask < 1 << keys.length; mask += 1) {
          const params = {
            ...DEFAULT_TWIN_PARAMS,
            ...Object.fromEntries(keys.map((key, i) => [key, mask & (1 << i) ? 100 : -100])),
          };
          if (!trianglesKeepOrientation(warpMesh(face.landmarks, params, GRID))) {
            failures.push(`${face.name} ${part} ${mask}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });
});

describe("얼굴 둘레 잔 격자", () => {
  const harin = FACES.find((face) => face.name === "harin")!;

  it("처음 값이면 잔 격자를 더해도 꼭짓점이 사진 자리 그대로다", () => {
    const mesh = warpMesh(harin.landmarks, DEFAULT_TWIN_PARAMS, GRID);
    expect(mesh.positions).toEqual(mesh.textures);
    expect(mesh.cols).toBeGreaterThan(GRID.cols + GRID.face - 4);
    expect(mesh.rows).toBeGreaterThan(GRID.rows + GRID.face - 4);
  });

  it("눈 크기 끝값은 고른 격자 한 칸보다 작은 눈 둘레에서도 꼭짓점 여럿을 1화소 넘게 옮긴다", () => {
    const { width, height } = harin.landmarks.image;
    for (const eyeSize of [100, -100]) {
      const mesh = warpMesh(harin.landmarks, { ...DEFAULT_TWIN_PARAMS, eyeSize }, GRID);
      const shifts = mesh.positions.map((q, i) => {
        const p = mesh.textures[i]!;
        return Math.hypot((q.x - p.x) * width, (q.y - p.y) * height);
      });
      expect(shifts.filter((d) => d > 1).length).toBeGreaterThanOrEqual(20);
    }
  });

  it("체형 막대와 얼굴 막대를 모두 끝값으로 섞어도 삼각형이 뒤집히지 않고 꼭짓점 줄 순서가 그대로다", () => {
    const ends = (key: keyof typeof TWIN_PARAM_RANGES) => [
      TWIN_PARAM_RANGES[key].min,
      TWIN_PARAM_RANGES[key].max,
    ];
    const failures: string[] = [];
    for (const bodyPreset of BODY_PRESETS) {
      for (const face of [100, -100])
        for (const shoulderWidth of ends("shoulderWidth"))
          for (const stretchX of ends("stretchX"))
            for (const stretchY of ends("stretchY")) {
              const params: TwinParams = {
                ...withValues(FACE_KEYS, face),
                bodyPreset,
                shoulderWidth,
                stretchX,
                stretchY,
              };
              const mesh = warpMesh(harin.landmarks, params, GRID);
              if (!trianglesKeepOrientation(mesh) || !vertexOrderKept(mesh)) {
                failures.push(
                  `${bodyPreset} 얼굴 ${face} 어깨 ${shoulderWidth} 가로 ${stretchX} 세로 ${stretchY}`,
                );
              }
            }
    }
    expect(failures).toEqual([]);
  });
});

describe("얼굴 확대용 그림", () => {
  const manifest = JSON.parse(readFileSync(join(TWINS, "face-detail.json"), "utf8")) as {
    image: { width: number; height: number };
    items: Record<string, { x: number; y: number; width: number; height: number } | undefined>;
  };

  it("마흔여덟 벌 모두 그림과 자른 자리가 있고, 자리는 사진 안이며 그림과 같은 4:5 비율이다", () => {
    const missing = FACES.filter(
      (face) => !existsSync(join(TWINS, face.name, "face.jpg")) || !manifest.items[face.name],
    ).map((face) => face.name);
    expect(missing).toEqual([]);
    const outside = FACES.filter((face) => {
      const rect = manifest.items[face.name]!;
      const { width, height } = face.landmarks.image;
      const ratio = rect.height / rect.width;
      return (
        rect.x < 0 ||
        rect.y < 0 ||
        rect.x + rect.width > width ||
        rect.y + rect.height > height ||
        Math.abs(ratio - manifest.image.height / manifest.image.width) > 0.01
      );
    }).map((face) => face.name);
    expect(outside).toEqual([]);
  });

  it("그림 가장자리를 흐리는 띠(타원 반지름 0.72 바깥)는 얼굴 윤곽에 걸리지 않는다", () => {
    const touching = FACES.filter((face) => {
      const rect = manifest.items[face.name]!;
      const { width, height } = face.landmarks.image;
      const cx = rect.x + rect.width / 2;
      const cy = rect.y + rect.height / 2;
      return FACE_OVAL.some((index) => {
        const point = face.landmarks.face[index]!;
        const dx = (point[0]! * width - cx) / (rect.width / 2);
        const dy = (point[1]! * height - cy) / (rect.height / 2);
        return Math.hypot(dx, dy) > 0.72;
      });
    }).map((face) => face.name);
    expect(touching).toEqual([]);
  });

  it("앱 자산 목록의 마흔여덟 칸은 저마다 자기 폴더의 그림과 자리를 가리킨다", () => {
    const source = readFileSync(join(TWINS, "../../src/ui/twin-assets.ts"), "utf8");
    const pairs = [
      ...source.matchAll(
        /faceDetail\(\s*"([^"]+)",\s*require\("\.\.\/\.\.\/assets\/twins\/([^"]+)\/face\.jpg"\),?\s*\)/g,
      ),
    ].map((match) => [match[1], match[2]]);
    expect(pairs.filter(([key, folder]) => key !== folder)).toEqual([]);
    expect(pairs.map(([key]) => key).sort()).toEqual(FACES.map((face) => face.name).sort());
  });
});
