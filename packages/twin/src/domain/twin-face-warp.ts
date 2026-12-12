import type { TwinParams } from "./twin-params";

/** landmarks.json 의 얼굴 점. 점마다 [x, y, …] 이고 0~1 비율이다. */
type FacePoints = readonly (readonly number[])[];

/** 화소 단위 옮김 양 */
export interface FaceShift {
  x: number;
  y: number;
}

/** 화소 단위 상자 */
export interface FaceBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * 얼굴 막대 변형. 얼굴 점으로 잡은 부위 영역 안에서만 점을 옮긴다.
 * box 는 변형이 닿을 수 있는 얼굴 둘레 상자다. 그 밖의 점은 어느 값에서도 움직이지 않는다.
 */
export interface FaceWarp {
  box: FaceBox;
  /** 얼굴 막대가 모두 처음 값이면 false 다. 그때 shift 는 늘 0 이다. */
  active: boolean;
  shift(x: number, y: number): FaceShift;
}

// Face Mesh 점 번호. 얼굴 윤곽은 이마 가운데(10)에서 사진 오른쪽으로 돌아 턱(152)을 지나 다시 이마로 온다.
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;
const CHIN = 152;
const FOREHEAD = 10;
/** 눈마다 바깥 꼬리, 안 꼬리, 윗꺼풀, 아랫꺼풀, 눈썹 아래 줄 둘 */
const EYES = [
  { outer: 33, inner: 133, upper: 159, lower: 145, brow: [52, 65] },
  { outer: 263, inner: 362, upper: 386, lower: 374, brow: [282, 295] },
] as const;
const NOSE = { bridge: 6, tip: 1, top: 4, wingLeft: 64, wingRight: 294, under: 2 } as const;
const MOUTH = {
  left: 61,
  right: 291,
  upperOuter: 0,
  upperInner: 13,
  lowerInner: 14,
  lowerOuter: 17,
};

/**
 * 막대 끝(±100)에서 바뀌는 양. 길이 항목은 기준 길이 대비, 배율 항목은 부위 안 배율이다.
 * 끝값은 셀카 보정 앱의 막대 끝보다 조금 큰 정도로 잡았다.
 */
const STRENGTH = {
  faceWidth: 0.06,
  cheekWidth: 0.06,
  jawWidth: 0.08,
  chinTaper: 0.1,
  chinLength: 0.12,
  midFace: 0.1,
  eyeSize: 0.2,
  eyeWidth: 0.15,
  eyeHeight: 0.2,
  eyeGap: 0.07,
  /** 도(°) */
  eyeTilt: 8,
  noseSize: 0.18,
  noseWing: 0.2,
  noseLength: 0.1,
  mouthSize: 0.14,
  mouthWidth: 0.16,
  lipThickness: 0.18,
  philtrum: 0.2,
  mouthCorner: 0.15,
} as const;

/** 얼굴 막대 키. 이 파일이 맡는 항목이다. */
export type TwinFaceKey = keyof typeof STRENGTH;

/** 윤곽 대비 거리로 잰 얼굴 둘레 창. INNER 안은 그대로 옮기고 OUTER 에서 0 이 된다. */
const WINDOW_INNER = 1.25;
const WINDOW_OUTER = 1.42;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 부위를 옮기는 가중. 가운데 1, 가장자리(r=1)와 그 밖 0 이고 가장자리에서 기울기도 0 이다. */
const bump = (r2: number): number => (r2 >= 1 ? 0 : (1 - r2) * (1 - r2));

/**
 * 부위를 키우는 가중. 반경 PLATEAU 안은 1 이라 부위가 고르게 커지고, 그 밖에서 가장자리까지 줄어든다.
 * 가운데만 부푸는 꼴이면 눈꼬리, 입꼬리가 거의 움직이지 않는다.
 */
const PLATEAU = 0.35;
const plateau = (r2: number): number => (r2 >= 1 ? 0 : 1 - smoothstep(PLATEAU, 1, Math.sqrt(r2)));

/** 윤곽을 따라가는 항목의 바깥 감쇠. 윤곽(t=1)까지 1, 윤곽 1.38배에서 0 이다. */
const RIM_OUTER = 1.38;
/** 윤곽 항목을 모두 끝까지 밀어도 윤곽이 움직이는 최대 비율(반폭 대비) */
const RIM_CAP = 0.12;
const edgeFalloff = (t: number): number => 1 - smoothstep(1, RIM_OUTER, t);

interface Ab {
  a: number;
  b: number;
}

/** 틀 좌표의 타원 영역. 위쪽과 아래쪽 반경을 따로 둔다. */
interface Region {
  a: number;
  b: number;
  ra: number;
  up: number;
  down: number;
}

function regionR2(region: Region, a: number, b: number): number {
  const da = (a - region.a) / region.ra;
  const db = (b - region.b) / (b < region.b ? region.up : region.down);
  return da * da + db * db;
}

/**
 * 얼굴 틀. 두 눈 가운데가 원점, 눈 사이를 잇는 선이 가로축(a, 사진 오른쪽 +), 그 수직이 세로축(b, 아래 +)이다.
 * 얼굴이 조금 기울어도 좌우를 같게 계산하려고 쓴다.
 */
interface Frame {
  ox: number;
  oy: number;
  ux: number;
  uy: number;
  toFrame(x: number, y: number): Ab;
}

function makeFrame(left: FaceShift, right: FaceShift): Frame | null {
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return null;
  const ux = dx / length;
  const uy = dy / length;
  const ox = (left.x + right.x) / 2;
  const oy = (left.y + right.y) / 2;
  return {
    ox,
    oy,
    ux,
    uy,
    toFrame: (x, y) => ({ a: (x - ox) * ux + (y - oy) * uy, b: -(x - ox) * uy + (y - oy) * ux }),
  };
}

/** 높이 b 에서 얼굴 윤곽까지의 가로 거리를 한쪽씩 표로 둔다. */
interface HalfWidths {
  at(side: number, b: number): number;
}

const HALF_SAMPLES = 128;

function halfWidths(oval: readonly Ab[], top: number, chin: number, floor: number): HalfWidths {
  const sideTable = (sign: number): Float64Array => {
    const points = oval
      .filter((p) => p.a * sign >= 0 || Math.abs(p.a) < 1e-9)
      .map((p) => ({ b: p.b, w: Math.abs(p.a) }))
      .sort((p, q) => p.b - q.b);
    const table = new Float64Array(HALF_SAMPLES + 1);
    // 윤곽 점이 한쪽에 하나도 없는 점 자료는 그쪽 반폭을 바닥값으로 둔다.
    if (points.length === 0) return table.fill(floor);
    let j = 0;
    for (let i = 0; i <= HALF_SAMPLES; i += 1) {
      const b = top + ((chin - top) * i) / HALF_SAMPLES;
      while (j < points.length - 2 && points[j + 1]!.b < b) j += 1;
      const p = points[j]!;
      const q = points[Math.min(j + 1, points.length - 1)]!;
      const t = q.b > p.b ? Math.min(1, Math.max(0, (b - p.b) / (q.b - p.b))) : 0;
      table[i] = Math.max(floor, p.w + (q.w - p.w) * t);
    }
    return table;
  };
  const left = sideTable(-1);
  const right = sideTable(1);
  return {
    at(side, b) {
      const table = side < 0 ? left : right;
      const u = ((Math.min(chin, Math.max(top, b)) - top) / (chin - top)) * HALF_SAMPLES;
      const i = Math.min(HALF_SAMPLES - 1, Math.floor(u));
      const t = u - i;
      return table[i]! + (table[i + 1]! - table[i]!) * t;
    },
  };
}

/** 윤곽 가운데에서 잰 각도별 윤곽 반경. 얼굴 둘레 창을 계산한다. */
interface Rim {
  ca: number;
  cb: number;
  /** 윤곽 대비 거리. 1 이 윤곽 위다. */
  rho(a: number, b: number): number;
}

function makeRim(oval: readonly Ab[]): Rim {
  const ca = oval.reduce((sum, p) => sum + p.a, 0) / oval.length;
  const cb = (Math.min(...oval.map((p) => p.b)) + Math.max(...oval.map((p) => p.b))) / 2;
  const rays = oval
    .map((p) => ({ angle: Math.atan2(p.b - cb, p.a - ca), radius: Math.hypot(p.a - ca, p.b - cb) }))
    .sort((p, q) => p.angle - q.angle);
  const radiusAt = (angle: number): number => {
    const last = rays[rays.length - 1]!;
    let prev = { angle: last.angle - 2 * Math.PI, radius: last.radius };
    for (const ray of [...rays, { angle: rays[0]!.angle + 2 * Math.PI, radius: rays[0]!.radius }]) {
      if (angle <= ray.angle) {
        const t = ray.angle > prev.angle ? (angle - prev.angle) / (ray.angle - prev.angle) : 0;
        return prev.radius + (ray.radius - prev.radius) * t;
      }
      prev = ray;
    }
    return last.radius;
  };
  return {
    ca,
    cb,
    rho(a, b) {
      const da = a - ca;
      const db = b - cb;
      const distance = Math.hypot(da, db);
      if (distance === 0) return 0;
      return distance / radiusAt(Math.atan2(db, da));
    },
  };
}

type Term = (a: number, b: number, out: Ab) => void;

const valueOf = (params: TwinParams, key: TwinFaceKey): number => {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value / 100 : 0;
};

/**
 * 얼굴 점과 막대 값으로 얼굴 변형을 만든다. 얼굴 점이 모자라면 null 이다.
 * 항목마다 부위 영역 안에서만 옮김 양을 내고, 합친 뒤 얼굴 둘레 창을 곱한다.
 */
export function faceWarpModel(
  face: FacePoints,
  width: number,
  height: number,
  params: TwinParams,
): FaceWarp | null {
  const px = (index: number): FaceShift | null => {
    const value = face[index];
    const x = value?.[0];
    const y = value?.[1];
    if (
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return null;
    }
    return { x: x * width, y: y * height };
  };
  const mid = (p: FaceShift | null, q: FaceShift | null): FaceShift | null =>
    p && q ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : null;
  const leftEye = mid(px(EYES[0].outer), px(EYES[0].inner));
  const rightEye = mid(px(EYES[1].outer), px(EYES[1].inner));
  if (!leftEye || !rightEye) return null;
  const frame = makeFrame(leftEye, rightEye);
  if (!frame) return null;
  const at = (index: number): Ab | null => {
    const p = px(index);
    return p ? frame.toFrame(p.x, p.y) : null;
  };
  const oval = FACE_OVAL.map(at);
  if (oval.some((p) => p === null)) return null;
  const rimPoints = oval as Ab[];
  const need = [
    CHIN,
    FOREHEAD,
    NOSE.bridge,
    NOSE.tip,
    NOSE.top,
    NOSE.wingLeft,
    NOSE.wingRight,
    NOSE.under,
    MOUTH.left,
    MOUTH.right,
    MOUTH.upperOuter,
    MOUTH.upperInner,
    MOUTH.lowerInner,
    MOUTH.lowerOuter,
    ...EYES.flatMap((eye) => [eye.outer, eye.inner, eye.upper, eye.lower, ...eye.brow]),
  ];
  const p: Record<number, Ab> = {};
  for (const index of need) {
    const point = at(index);
    if (!point) return null;
    p[index] = point;
  }

  const top = p[FOREHEAD]!.b;
  const chin = p[CHIN]!.b;
  if (!(chin > 0 && top < 0)) return null;
  const maxHalf = Math.max(...rimPoints.map((point) => Math.abs(point.a)));
  const half = halfWidths(rimPoints, top, chin, maxHalf * 0.25);
  const rim = makeRim(rimPoints);

  // 얼굴 둘레 상자: 윤곽을 창 끝 배율로 키운 점을 사진 좌표로 돌려 감싼다.
  const corners = rimPoints.map((point) => {
    const a = rim.ca + (point.a - rim.ca) * WINDOW_OUTER;
    const b = rim.cb + (point.b - rim.cb) * WINDOW_OUTER;
    return { x: frame.ox + a * frame.ux - b * frame.uy, y: frame.oy + a * frame.uy + b * frame.ux };
  });
  const box: FaceBox = {
    left: Math.min(...corners.map((c) => c.x)),
    right: Math.max(...corners.map((c) => c.x)),
    top: Math.min(...corners.map((c) => c.y)),
    bottom: Math.max(...corners.map((c) => c.y)),
  };
  const frameMinA = Math.min(...rimPoints.map((c) => rim.ca + (c.a - rim.ca) * WINDOW_OUTER));
  const frameMaxA = Math.max(...rimPoints.map((c) => rim.ca + (c.a - rim.ca) * WINDOW_OUTER));
  const frameMinB = Math.min(...rimPoints.map((c) => rim.cb + (c.b - rim.cb) * WINDOW_OUTER));
  const frameMaxB = Math.max(...rimPoints.map((c) => rim.cb + (c.b - rim.cb) * WINDOW_OUTER));

  const terms: Term[] = [];
  const s = (key: TwinFaceKey) => valueOf(params, key);

  const mouthB = (p[MOUTH.upperInner]!.b + p[MOUTH.lowerInner]!.b) / 2;
  const mouthA = (p[MOUTH.left]!.a + p[MOUTH.right]!.a) / 2;
  const mouthHalf = Math.max(1e-6, (p[MOUTH.right]!.a - p[MOUTH.left]!.a) / 2);
  const underB = p[NOSE.under]!.b;
  const lipTop = p[MOUTH.upperOuter]!.b;
  const lipBottom = p[MOUTH.lowerOuter]!.b;
  const jaw = Math.max(1e-6, chin - mouthB);

  // 윤곽을 따라 좌우로 미는 항목: 얼굴 폭, 광대, 턱선, 턱 끝. 가운데 선(코, 입 가운데)은 움직이지 않는다.
  // 눈높이를 지나는 얼굴 폭과 광대는 가로 꼴을 가파르게 잡아 눈꼬리(반폭의 0.7 안팎)가 거의 움직이지 않게 한다.
  // 항목마다 반폭 대비 옮김 비율을 내고, 합친 비율을 RIM_CAP 안으로 눌러 여러 항목이 겹쳐도 윤곽 밖이 접히지 않게 한다.
  const rimParts: {
    amount: number;
    shape: (t: number) => number;
    height: (b: number) => number;
  }[] = [];
  const gauss = (center: number, sigma: number) => (b: number) => {
    const z = (b - center) / sigma;
    return z * z > 9 ? 0 : Math.exp(-z * z);
  };
  const faceWidth = s("faceWidth");
  if (faceWidth !== 0) {
    rimParts.push({
      amount: faceWidth * STRENGTH.faceWidth,
      shape: (t) => t ** 5,
      height: (b) => smoothstep(top, top * 0.3, b),
    });
  }
  const cheekWidth = s("cheekWidth");
  if (cheekWidth !== 0) {
    const tipB = p[NOSE.tip]!.b;
    rimParts.push({
      amount: cheekWidth * STRENGTH.cheekWidth,
      shape: (t) => t ** 5,
      height: gauss(tipB * 0.3, tipB * 0.45),
    });
  }
  const jawWidth = s("jawWidth");
  if (jawWidth !== 0) {
    rimParts.push({
      amount: jawWidth * STRENGTH.jawWidth,
      shape: (t) => t * t,
      height: gauss(mouthB + jaw * 0.05, jaw * 0.55),
    });
  }
  const chinTaper = s("chinTaper");
  if (chinTaper !== 0) {
    rimParts.push({
      amount: chinTaper * STRENGTH.chinTaper,
      shape: (t) => t,
      height: gauss(chin - jaw * 0.2, jaw * 0.45),
    });
  }
  if (rimParts.length > 0) {
    terms.push((a, b, out) => {
      const w = half.at(a, b);
      const t = Math.abs(a) / w;
      if (t >= RIM_OUTER) return;
      let ratio = 0;
      for (const part of rimParts) {
        const h = part.height(b);
        if (h !== 0) ratio += part.amount * part.shape(t) * h;
      }
      if (ratio === 0) return;
      out.a += Math.sign(a) * w * RIM_CAP * Math.tanh(ratio / RIM_CAP) * edgeFalloff(t);
    });
  }

  // 위아래로 옮기는 항목은 얼굴 안쪽만 옮기고, 윤곽 근처에서 줄어든다.
  // 입 높이 아래는 입 높이의 폭으로 본다. 턱선을 따라 폭이 좁아지면 턱 둘레가 위아래로 눌린다.
  const inside = (a: number, b: number): number => {
    const w = Math.max(half.at(a, b), half.at(a, mouthB));
    return 1 - smoothstep(0.9, 1.3, Math.abs(a) / w);
  };
  const chinLength = s("chinLength");
  if (chinLength !== 0) {
    const amount = chinLength * STRENGTH.chinLength * jaw;
    terms.push((a, b, out) => {
      if (b <= mouthB) return;
      const f = b <= chin ? smoothstep(mouthB, chin, b) : 1 - smoothstep(chin, chin + jaw * 1.1, b);
      if (f === 0) return;
      out.b += amount * f * inside(a, b);
    });
  }
  const midFace = s("midFace");
  if (midFace !== 0) {
    const eyeLow = Math.max(p[EYES[0].lower]!.b, p[EYES[1].lower]!.b);
    const length = Math.max(1e-6, underB - eyeLow);
    const amount = midFace * STRENGTH.midFace * length;
    terms.push((a, b, out) => {
      if (b <= eyeLow) return;
      const f =
        b <= chin ? smoothstep(eyeLow, underB, b) : 1 - smoothstep(chin, chin + jaw * 1.1, b);
      if (f === 0) return;
      out.b += amount * f * inside(a, b);
    });
  }
  const philtrum = s("philtrum");
  if (philtrum !== 0) {
    const amount = philtrum * STRENGTH.philtrum * Math.max(0, lipTop - underB);
    terms.push((a, b, out) => {
      if (b <= underB || b >= chin) return;
      const f = b <= lipTop ? smoothstep(underB, lipTop, b) : 1 - smoothstep(lipBottom, chin, b);
      if (f === 0) return;
      const across = 1 - smoothstep(0.9, 1.5, Math.abs(a - mouthA) / mouthHalf);
      out.b += amount * f * across;
    });
  }

  // 눈: 눈마다 눈꼬리 가운데를 중심으로 한 타원 영역. 위쪽 반경은 눈썹 아래 줄에 닿지 않게 잡는다.
  const eyeRegions = EYES.map((eye) => {
    const outer = p[eye.outer]!;
    const inner = p[eye.inner]!;
    const center = { a: (outer.a + inner.a) / 2, b: (outer.b + inner.b) / 2 };
    // 눈꼬리 두 점이 겹친 점 자료에서도 영역 반경이 0 이 되지 않게 아래를 받친다.
    const halfWidth = Math.max(1e-6, Math.abs(outer.a - inner.a) / 2);
    const browB = (p[eye.brow[0]]!.b + p[eye.brow[1]]!.b) / 2;
    const region: Region = {
      a: center.a,
      b: center.b,
      ra: halfWidth * 1.8,
      up: Math.min(halfWidth * 1.3, Math.max(1e-6, center.b - browB) * 0.75),
      down: halfWidth * 1.3,
    };
    return { region, side: Math.sign(center.a) || 1 };
  });
  const eyeSize = s("eyeSize");
  const eyeWidth = s("eyeWidth");
  const eyeHeight = s("eyeHeight");
  const eyeGap = s("eyeGap");
  const eyeTilt = s("eyeTilt");
  if (eyeSize !== 0 || eyeWidth !== 0 || eyeHeight !== 0 || eyeGap !== 0 || eyeTilt !== 0) {
    const scaleA = eyeSize * STRENGTH.eyeSize + eyeWidth * STRENGTH.eyeWidth;
    const scaleB = eyeSize * STRENGTH.eyeSize + eyeHeight * STRENGTH.eyeHeight;
    for (const { region, side } of eyeRegions) {
      const gap = side * eyeGap * STRENGTH.eyeGap * (Math.abs(region.a) || 1);
      // 사진 왼쪽 눈은 시계 반대 방향으로 돌려야 바깥 꼬리가 올라간다.
      const angle = (-side * eyeTilt * STRENGTH.eyeTilt * Math.PI) / 180;
      const cos = Math.cos(angle) - 1;
      const sin = Math.sin(angle);
      terms.push((a, b, out) => {
        const r2 = regionR2(region, a, b);
        if (r2 >= 1) return;
        // 눈은 영역 안쪽이 통째로 커지고, 옮겨지고, 돌아야 눈꼬리까지 따라간다.
        const w = plateau(r2);
        const da = a - region.a;
        const db = b - region.b;
        out.a += (scaleA * da + gap + da * cos - db * sin) * w;
        out.b += (scaleB * db + da * sin + db * cos) * w;
      });
    }
  }

  // 코: 콧대에서 코 밑까지. 아래쪽 반경은 윗입술에 닿지 않게 잡는다.
  const noseHalf = Math.max(1e-6, (p[NOSE.wingRight]!.a - p[NOSE.wingLeft]!.a) / 2);
  const wingB = (p[NOSE.wingLeft]!.b + p[NOSE.wingRight]!.b) / 2;
  const tip = p[NOSE.tip]!;
  const bridgeB = p[NOSE.bridge]!.b;
  const noseSize = s("noseSize");
  if (noseSize !== 0) {
    const centerB = (p[NOSE.top]!.b + wingB) / 2;
    const region: Region = {
      a: tip.a,
      b: centerB,
      ra: noseHalf * 1.6,
      up: Math.max(1e-6, centerB - bridgeB) * 0.75,
      down: Math.max(1e-6, lipTop - centerB) * 0.85,
    };
    const scale = noseSize * STRENGTH.noseSize;
    terms.push((a, b, out) => {
      const w = plateau(regionR2(region, a, b));
      if (w === 0) return;
      out.a += scale * (a - region.a) * w;
      out.b += scale * (b - region.b) * w;
    });
  }
  const noseWing = s("noseWing");
  if (noseWing !== 0) {
    const region: Region = {
      a: tip.a,
      b: wingB,
      ra: noseHalf * 1.7,
      up: Math.max(1e-6, wingB - bridgeB) * 0.4,
      down: Math.max(1e-6, lipTop - wingB) * 0.85,
    };
    const scale = noseWing * STRENGTH.noseWing;
    terms.push((a, b, out) => {
      const w = plateau(regionR2(region, a, b));
      if (w !== 0) out.a += scale * (a - region.a) * w;
    });
  }
  const noseLength = s("noseLength");
  if (noseLength !== 0) {
    const region: Region = {
      a: tip.a,
      b: tip.b,
      ra: noseHalf * 1.6,
      up: Math.max(1e-6, tip.b - bridgeB) * 0.85,
      down: Math.max(1e-6, lipTop - tip.b) * 0.9,
    };
    const amount = noseLength * STRENGTH.noseLength * Math.max(0, tip.b - bridgeB);
    terms.push((a, b, out) => {
      const w = bump(regionR2(region, a, b));
      if (w !== 0) out.b += amount * w;
    });
  }

  // 입: 입꼬리 가운데를 중심으로 한 타원 영역. 위쪽 반경은 코 밑에 닿지 않게 잡는다.
  const mouthRegion: Region = {
    a: mouthA,
    b: mouthB,
    ra: mouthHalf * 1.6,
    up: Math.max(1e-6, mouthB - underB) * 0.9,
    down: Math.max(1e-6, chin - mouthB) * 0.75,
  };
  const mouthSize = s("mouthSize");
  const mouthWidth = s("mouthWidth");
  const lipThickness = s("lipThickness");
  if (mouthSize !== 0 || mouthWidth !== 0 || lipThickness !== 0) {
    const scaleA = mouthSize * STRENGTH.mouthSize + mouthWidth * STRENGTH.mouthWidth;
    const scaleB = mouthSize * STRENGTH.mouthSize + lipThickness * STRENGTH.lipThickness;
    terms.push((a, b, out) => {
      const w = plateau(regionR2(mouthRegion, a, b));
      if (w === 0) return;
      out.a += scaleA * (a - mouthRegion.a) * w;
      out.b += scaleB * (b - mouthRegion.b) * w;
    });
  }
  const mouthCorner = s("mouthCorner");
  if (mouthCorner !== 0) {
    const radius = mouthHalf * 0.55;
    const lift = -mouthCorner * STRENGTH.mouthCorner * mouthHalf;
    for (const corner of [p[MOUTH.left]!, p[MOUTH.right]!]) {
      terms.push((a, b, out) => {
        const da = a - corner.a;
        const db = b - corner.b;
        const w = bump((da * da + db * db) / (radius * radius));
        if (w !== 0) out.b += lift * w;
      });
    }
  }

  const active = terms.length > 0;
  const zero: FaceShift = { x: 0, y: 0 };
  return {
    box,
    active,
    shift(x, y) {
      if (!active) return zero;
      const { a, b } = frame.toFrame(x, y);
      if (a <= frameMinA || a >= frameMaxA || b <= frameMinB || b >= frameMaxB) return zero;
      const windowWeight = 1 - smoothstep(WINDOW_INNER, WINDOW_OUTER, rim.rho(a, b));
      if (windowWeight === 0) return zero;
      const out: Ab = { a: 0, b: 0 };
      for (const term of terms) term(a, b, out);
      const da = out.a * windowWeight;
      const db = out.b * windowWeight;
      return { x: da * frame.ux - db * frame.uy, y: da * frame.uy + db * frame.ux };
    },
  };
}
