import { BODY_PRESET_SHAPES, clampParam, type TwinParams } from "./twin-params";

/** landmarks.json 의 몸 점. 점마다 [x, y, …] 이고 0~1 비율이다. */
type PosePoints = readonly (readonly number[])[];

/** 화소 단위 옮김 양 */
export interface BodyShift {
  x: number;
  y: number;
}

/**
 * 체형 변형. 몸 점으로 잡은 몸통, 팔, 다리 둘레에서만 점을 옮긴다.
 * 몸통 띠(어깨, 허리, 골반)는 가로로, 「다리 길이」 는 세로로만 옮긴다.
 */
export interface BodyWarp {
  /** 체형 항목이 모두 처음 값이면 false 다. 그때 shift 는 늘 0 이다. */
  active: boolean;
  /** 늘려 맞추기의 기준점(화소). 몸 가운데 선과 발목 높이다. */
  anchor: { x: number; y: number };
  /** 높이선(화소). 옷 상자를 고를 때 꺾이는 높이를 따로 짚는다. */
  levels: readonly number[];
  shift(x: number, y: number): BodyShift;
}

// Pose 점 번호. 사진 왼쪽에 보이는 몸이 right(12, 14, 16, 24, 26, 28)다.
const POSE = {
  nose: 0,
  shoulder: [11, 12],
  elbow: [13, 14],
  wrist: [15, 16],
  hip: [23, 24],
  knee: [25, 26],
  ankle: [27, 28],
} as const;

/** 막대 끝(±100)에서 바뀌는 양. 폭 항목은 그 부위 반폭 대비, 「다리 길이」 는 골반에서 발목까지 대비다. */
const STRENGTH = {
  shoulderWidth: 0.15,
  waistWidth: 0.12,
  hipWidth: 0.12,
  thighWidth: 0.12,
  calfWidth: 0.12,
  armWidth: 0.15,
  legLength: 0.06,
} as const;

/** 체형 막대 키. 이 파일이 맡는 항목이다. */
export type TwinBodyKey = keyof typeof STRENGTH;

/** 골반에서 발목까지 길이가 발목 높이에서 차지하는 가장 큰 몫. 트윈 마흔여덟 벌 실측은 0.43~0.46 이다. */
const LEG_SHARE_MAX = 0.47;

/**
 * 「다리 길이」 를 늘렸을 때 발목 위 몸이 발목 높이 대비 가장 많이 자라는 배율. 줄이는 쪽은 1 이다.
 * 무대와 정면 사진은 「위아래」 늘림과 이 배율을 함께 곱해 위쪽 여백을 잡는다.
 */
export function legLengthGrowth(legLength: number | undefined): number {
  const value = Math.max(0, clampParam("legLength", legLength));
  return 1 + (value / 100) * STRENGTH.legLength * LEG_SHARE_MAX;
}

/** 체형 막대 키 목록. 처음 값 판정과 시험이 쓴다. */
export const TWIN_BODY_KEYS = Object.keys(STRENGTH) as readonly TwinBodyKey[];

// 트윈 여섯 마스크에서 잰 비율. S 는 어깨 점 반폭, H 는 골반 점 반폭이다.
// 허리 몸통 반폭은 0.72S(세린 71px 대 99px), 팔 굵기는 약 0.48S, 허벅지 바깥은 골반 점에서 약 2H, 무릎 다리 폭은 약 1.15H 다.
const TORSO = { neck: 0.35, shoulder: 1, chest: 0.85, waist: 0.72 } as const;
const HIP_TORSO = { hip: 1.9, upperThigh: 2 } as const;
const ARM_RADIUS = 0.24;
const LEG_RADIUS = { hip: 1, knee: 0.6, calf: 0.6, ankle: 0.35 } as const;
/**
 * 팔이 함께 옮겨지는 끝자리. 손목에서 팔꿈치에서 손목까지 길이의 이만큼 아래다.
 * 마스크의 손끝은 0.58~0.69 배 자리라, 팔 끝 감쇠(팔 반폭)가 손끝 아래에서 일어나게 둔다.
 */
const HAND = 0.9;
/** 몸통 밖으로 윤곽 이동량을 들고 가다 0 이 되는 거리(그 높이 몸통 반폭 대비) */
const TORSO_FADE = 0.6;
/** 팔 굵기 변형이 반폭 밖에서 0 이 되는 거리(반폭 대비) */
const LIMB_FADE = 0.5;
/** 두 다리 사이에서 안쪽 변형이 다 차는 거리(다리 축에서 몸 가운데 선까지 대비) */
const LEG_INNER = 0.6;
/** 몸통 이동에서 팔 이동으로 넘어가는 가장 짧은 거리(팔 반폭 대비). 팔 안쪽 가장자리 앞에서 넘어간다. */
const ARM_RAMP = 0.5;
/** 그 넘어가는 자리에서 팔이 몸통보다 안쪽으로 갈 수 있는 몫(넘어가는 거리 대비). 그물이 접히지 않게 막는다. */
const ARM_LAG = 1 / 3;
/**
 * 몸 밖에서 옮김 양을 0 으로 줄이는 거리의 하한(옮김 양 대비). 줄이는 곡선의 가장 가파른 곳이 1.5배라,
 * 2.5배면 그물 칸이 원래 폭의 0.4배 아래로 눌리지 않는다.
 */
const FADE_PER_SHIFT = 2.5;
/** 「다리 길이」 가 늘이기 시작하는 높이의 아래 끝(골반에서 무릎까지 대비). 팔이 아주 길어도 무릎 위에서 시작한다. */
const LEG_STRETCH_LIMIT = 0.75;
/** 팔 기울기를 정할 때 짚는 높이 수 */
const ARM_SAMPLES = 24;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  if (!(edge1 > edge0)) return value >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 높이마다 값을 정한 점들 사이를 부드럽게 잇는다. stops 는 높이 순이다. */
function along(stops: readonly (readonly [number, number])[], y: number): number {
  const first = stops[0]!;
  if (y <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i += 1) {
    const [y1, v1] = stops[i]!;
    const [y0, v0] = stops[i - 1]!;
    if (y <= y1) return v0 + (v1 - v0) * smoothstep(y0, y1, y);
  }
  return stops[stops.length - 1]![1];
}

/** 높이가 위에서 아래로 이어지는 꺾은선 위 x. 선 밖 높이면 null 이다. */
function lineX(points: readonly Px[], y: number): number | null {
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (y < a.y || y > b.y) continue;
    const t = b.y > a.y ? (y - a.y) / (b.y - a.y) : 0;
    return a.x + (b.x - a.x) * t;
  }
  return null;
}

interface Px {
  x: number;
  y: number;
}

/** 팔이나 다리 한쪽. 축은 위에서 아래로 이어진 꺾은선이다. */
interface Limb {
  axis: Px[];
  top: number;
  bottom: number;
}

interface BodyFrame {
  cx: number;
  shoulderHalf: number;
  hipHalf: number;
  chinY: number;
  shoulderY: number;
  armpitY: number;
  waistY: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  /** 「다리 길이」 가 늘이기 시작하는 높이. 팔 끝 아래라 팔과 손은 위 몸과 함께 통째로 옮겨진다. */
  legStretchY: number;
  arms: Limb[];
  legs: Limb[];
}

function pointAt(points: PosePoints, index: number, width: number, height: number): Px | null {
  const value = points[index];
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
}

/** 위에서 아래로 내려가는 점들이면 축을 낸다. 팔을 든 사진처럼 높이가 거꾸로면 null 이다. */
function limb(points: readonly (Px | null)[]): Limb | null {
  if (points.some((point) => point === null)) return null;
  const axis = points as Px[];
  for (let i = 1; i < axis.length; i += 1) if (!(axis[i]!.y > axis[i - 1]!.y)) return null;
  return { axis, top: axis[0]!.y, bottom: axis[axis.length - 1]!.y };
}

function bodyFrame(
  pose: PosePoints,
  width: number,
  height: number,
  chin: number | null,
): BodyFrame | null {
  const at = (index: number) => pointAt(pose, index, width, height);
  const [ls, rs] = POSE.shoulder.map(at);
  const [lh, rh] = POSE.hip.map(at);
  const [lk, rk] = POSE.knee.map(at);
  const [la, ra] = POSE.ankle.map(at);
  if (!ls || !rs || !lh || !rh || !lk || !rk || !la || !ra) return null;
  const shoulderY = (ls.y + rs.y) / 2;
  const hipY = (lh.y + rh.y) / 2;
  const kneeY = (lk.y + rk.y) / 2;
  const ankleY = (la.y + ra.y) / 2;
  const shoulderHalf = Math.abs(ls.x - rs.x) / 2;
  const hipHalf = Math.abs(lh.x - rh.x) / 2;
  if (!(hipY > shoulderY && kneeY > hipY && ankleY > kneeY && shoulderHalf > 0 && hipHalf > 0)) {
    return null;
  }
  const nose = at(POSE.nose);
  // 얼굴 점이 없으면 코와 어깨 사이 중간을 턱으로 본다. 턱이 어깨에 붙거나 아래로 잡히면 「어깨 폭」 이
  // 어깨선에서 계단으로 뛰므로, 어깨에서 골반 거리의 10% 위를 넘지 않게 둔다.
  const chinCeiling = shoulderY - (hipY - shoulderY) * 0.1;
  const chinY = Math.min(chin ?? (nose ? (nose.y + shoulderY) / 2 : chinCeiling), chinCeiling);
  const handYs: number[] = [];
  const arms = POSE.shoulder.flatMap((shoulderIndex, side) => {
    const shoulder = at(shoulderIndex);
    const elbow = at(POSE.elbow[side]!);
    const wrist = at(POSE.wrist[side]!);
    const hand =
      elbow && wrist
        ? { x: wrist.x + (wrist.x - elbow.x) * HAND, y: wrist.y + (wrist.y - elbow.y) * HAND }
        : null;
    // 팔 축이 곧지 않아 빠진 팔(손을 허리에 짚은 사진 등)도 손 높이는 「다리 길이」 늘이기 시작점에 셈한다.
    const lowest = hand ?? wrist;
    if (lowest) handYs.push(lowest.y);
    const arm = limb([shoulder, elbow, wrist, hand]);
    return arm ? [arm] : [];
  });
  const legs = POSE.hip.flatMap((hipIndex, side) => {
    const leg = limb([at(hipIndex), at(POSE.knee[side]!), at(POSE.ankle[side]!)]);
    return leg ? [leg] : [];
  });
  const armEnd = Math.max(hipY, ...handYs, ...arms.map((arm) => arm.bottom));
  return {
    cx: (ls.x + rs.x + lh.x + rh.x) / 4,
    shoulderHalf,
    hipHalf,
    chinY,
    shoulderY,
    armpitY: shoulderY + (hipY - shoulderY) * 0.25,
    waistY: shoulderY + (hipY - shoulderY) * 0.6,
    hipY,
    kneeY,
    ankleY,
    legStretchY: Math.min(armEnd, hipY + (kneeY - hipY) * LEG_STRETCH_LIMIT),
    arms,
    legs,
  };
}

const amount = (params: TwinParams, key: TwinBodyKey): number => {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? (value / 100) * STRENGTH[key] : 0;
};

/** 몸통 반폭(화소). 어깨 위는 목, 골반 아래는 두 허벅지를 함께 감싼 폭이다. */
function torsoHalf(frame: BodyFrame, y: number): number {
  const s = frame.shoulderHalf;
  const h = frame.hipHalf;
  const thigh = frame.hipY + (frame.kneeY - frame.hipY) * 0.3;
  return along(
    [
      [frame.chinY, TORSO.neck * s],
      [frame.shoulderY, TORSO.shoulder * s],
      [frame.armpitY, TORSO.chest * s],
      [frame.waistY, TORSO.waist * s],
      [frame.hipY, Math.max(TORSO.waist * s, HIP_TORSO.hip * h)],
      [thigh, Math.max(TORSO.waist * s, HIP_TORSO.upperThigh * h)],
    ],
    y,
  );
}

/**
 * 팔, 다리 굵기 변형. 축에서 떨어진 거리에 비례해 옮긴다.
 * 바깥쪽은 반폭 밖에서 반폭 절반 거리에 걸쳐 0 이 되고, carry 면 그 양을 그대로 들고 간다(다리. 몸 밖 감쇠는 몸통과 함께 한다).
 * inner 를 주면 몸 가운데 쪽은 그 거리 안에서 0 이 되게 줄인다. 두 다리 사이를 넘지 않게 할 때 쓴다.
 */
function limbShift(
  axisX: number,
  radius: number,
  k: number,
  x: number,
  inner: { toward: number; reach: number } | null,
  carry = false,
): number {
  const off = x - axisX;
  const distance = Math.abs(off);
  const towardCenter = inner !== null && Math.sign(off) === inner.toward;
  const full = towardCenter ? Math.min(radius, LEG_INNER * inner.reach) : radius;
  if (distance <= full) return k * off;
  if (carry && !towardCenter) return k * full * Math.sign(off);
  const end = towardCenter ? inner.reach : radius + LIMB_FADE * radius;
  if (distance >= end) return 0;
  return k * full * Math.sign(off) * (1 - smoothstep(full, end, distance));
}

/**
 * 「다리 길이」 세로 이동. 골반에서 발목까지 길이가 막대 끝에서 ±6% 바뀌게, 팔 끝 아래에서 발목 사이를 늘인다.
 * 그 위 몸과 팔은 통째로 옮기고, 발목 아래는 그대로다. 골반 바로 아래부터 늘이면 그 높이에 걸친 손과 아래팔도 늘어난다.
 */
function legLengthShift(frame: BodyFrame, s: number, y: number): number {
  if (s === 0 || y >= frame.ankleY) return 0;
  const rise = s * (frame.ankleY - frame.hipY);
  const length = frame.ankleY - frame.legStretchY;
  // 늘이는 몫 g 는 늘이는 구간 양 끝 근처에서 선형으로 0 이 된다. G(y) 는 y 에서 발목까지 g 의 적분이다.
  const ramp = 0.12 * length;
  const y0 = frame.legStretchY;
  const y1 = y0 + ramp;
  const y3 = frame.ankleY;
  const y2 = y3 - ramp;
  const total = length - ramp;
  const integral = (from: number): number => {
    if (from <= y0) return total;
    if (from <= y1) {
      const t = (from - y0) / ramp;
      return total - (ramp * t * t) / 2;
    }
    if (from <= y2) return y2 - from + ramp / 2;
    const t = (y3 - from) / ramp;
    return (ramp * t * t) / 2;
  };
  return -rise * (integral(y) / total);
}

/** 팔 하나의 가로 이동. 어깨 높이에서 a0 이고 아래로 내려갈수록 기울기 theta 만큼 바깥으로 더 간다. 팔이 곧게 움직인다. */
interface ArmMotion {
  limb: Limb;
  side: number;
  a0: number;
  theta: number;
}

/** 한 높이에서 팔 하나가 쓰는 값 */
interface ArmRow {
  /** 팔이 그 높이에 있는 정도(0~1). 어깨와 손끝 근처에서 서서히 0 이 된다. */
  weight: number;
  /** 몸 가운데 선에서 팔 안쪽 가장자리, 팔 바깥 끝까지 거리 */
  inner: number;
  outer: number;
  /** 몸통 이동에서 팔 이동으로 넘어가기 시작하는 거리 */
  start: number;
  /** 팔 전체의 바깥쪽 이동 */
  a: number;
  /** 팔 안쪽 가장자리 자리의 몸통과 다리 이동 */
  atInner: number;
  /** 팔 밖에서 이동을 0 으로 줄이는 거리 */
  fade: number;
}

/** 한 높이에서 몸 한쪽이 쓰는 값 */
interface BodySideRow {
  /** 몸 가운데 선에서 몸통과 다리 바깥 가장자리까지 거리 */
  edge: number;
  /** 그 바깥에서 이동을 0 으로 줄이는 거리 */
  fade: number;
  arms: ArmRow[];
}

/** 한 높이의 몸 변형 값. 그물 한 줄의 점들이 나눠 쓴다. */
interface BodyRow {
  e: number;
  half: number;
  legs: (x: number) => number;
  left: BodySideRow;
  right: BodySideRow;
  /** 「팔 굵기」 를 거는 팔 축 x 와 그 높이 세기 */
  thickness: { axisX: number; weight: number }[];
}

/**
 * 체형 변형 모형을 만든다. chin 은 얼굴 점 가장 아래 높이(화소)다. 몸 점이 모자라면 null 이다.
 *
 * 한 높이의 가로 이동은 몸 가운데 선에서 바깥쪽으로 이렇게 잇는다.
 * 1. 몸통 안은 가운데에서 떨어진 거리에 비례해 옮기고, 다리는 다리 축에서 떨어진 거리에 비례해 옮긴다.
 * 2. 그 높이에 팔이 없으면 몸 윤곽의 이동량을 몸 밖에서 서서히 0 으로 줄인다.
 * 3. 팔이 있으면 팔 안쪽 가장자리 앞에서 팔 이동으로 넘어가고, 팔 전체를 같은 양으로 옮긴 뒤 팔 밖에서 0 으로 줄인다.
 * 팔 이동은 높이에 따라 곧게 변하므로 팔이 굵어지거나 팔꿈치에서 꺾이지 않는다.
 * 팔 기울기는 팔이 넓어진 허리나 골반을 파고들지 않을 만큼만 바깥으로 연다.
 */
export function bodyWarpModel(
  pose: PosePoints,
  width: number,
  height: number,
  chin: number | null,
  params: TwinParams,
): BodyWarp | null {
  const frame = bodyFrame(pose, width, height, chin);
  if (!frame) return null;
  const shape = BODY_PRESET_SHAPES[params.bodyPreset];
  const shoulder = shape.shoulder - 1 + amount(params, "shoulderWidth");
  const waist = shape.waist - 1 + amount(params, "waistWidth");
  const hip = shape.hip - 1 + amount(params, "hipWidth");
  const thigh = amount(params, "thighWidth");
  const calf = amount(params, "calfWidth");
  const arm = amount(params, "armWidth");
  const leg = amount(params, "legLength");
  const active = [shoulder, waist, hip, thigh, calf, arm, leg].some((value) => value !== 0);
  const { cx } = frame;
  const midThigh = frame.hipY + (frame.kneeY - frame.hipY) * 0.5;
  const upperThigh = frame.hipY + (frame.kneeY - frame.hipY) * 0.2;
  // 어깨 폭은 가슴까지 함께 줄고 넓어져 허리에서 0 이 된다. 어깨만 움직이면 팔이 가슴을 파고든다.
  const rate = (y: number): number =>
    shoulder *
      along(
        [
          [frame.chinY, 0],
          [frame.shoulderY, 1],
          [frame.armpitY, 1],
          [frame.waistY, 0],
        ],
        y,
      ) +
    waist *
      along(
        [
          [frame.armpitY, 0],
          [frame.waistY, 1],
          [frame.hipY, 0],
        ],
        y,
      ) +
    hip *
      along(
        [
          [frame.waistY, 0],
          [frame.hipY, 1],
          [upperThigh, 1],
          [midThigh, 0],
        ],
        y,
      );
  const legLength = frame.kneeY - frame.hipY;
  const calfLength = frame.ankleY - frame.kneeY;
  const legRadius = (y: number): number =>
    along(
      [
        [frame.hipY, LEG_RADIUS.hip],
        [frame.kneeY, LEG_RADIUS.knee],
        [frame.kneeY + calfLength * 0.35, LEG_RADIUS.calf],
        [frame.ankleY, LEG_RADIUS.ankle],
      ],
      y,
    ) * frame.hipHalf;
  const legRate = (y: number): number =>
    thigh *
      along(
        [
          [frame.hipY, 0],
          [frame.hipY + legLength * 0.15, 1],
          [frame.kneeY - legLength * 0.1, 1],
          [frame.kneeY, 0],
        ],
        y,
      ) +
    calf *
      along(
        [
          [frame.kneeY, 0],
          [frame.kneeY + calfLength * 0.15, 1],
          [frame.ankleY - calfLength * 0.15, 1],
          [frame.ankleY, 0],
        ],
        y,
      );
  /** 그 높이 다리 굵기 가로 이동(부호 있음). 높이마다 한 번 만들어 그 줄 점들이 나눠 쓴다. */
  const legsAt = (y: number): ((x: number) => number) => {
    const k = legRate(y);
    if (k === 0) return () => 0;
    const radius = legRadius(y);
    const axes = frame.legs.flatMap((limb) => {
      const axisX = lineX(limb.axis, y);
      if (axisX === null) return [];
      return [{ axisX, inner: { toward: Math.sign(cx - axisX), reach: Math.abs(cx - axisX) } }];
    });
    return (x: number): number => {
      let dx = 0;
      for (const { axisX, inner } of axes) dx += limbShift(axisX, radius, k, x, inner, true);
      return dx;
    };
  };
  /** 그 높이 그 쪽 몸(몸통과 다리) 바깥 가장자리까지 거리 */
  const coreEdge = (side: number, y: number, half: number): number => {
    let edge = half;
    for (const limb of frame.legs) {
      const axisX = lineX(limb.axis, y);
      if (axisX === null || Math.sign(axisX - cx) !== side) continue;
      edge = Math.max(edge, Math.abs(axisX - cx) + legRadius(y));
    }
    return edge;
  };
  /** 몸통과 다리만의 바깥쪽 이동(몸 가운데 선에서 u 만큼 떨어진 자리) */
  const core = (side: number, u: number, e: number, half: number, legs: (x: number) => number): number =>
    e * Math.min(u, half) + side * legs(cx + side * u);
  const armRadius = ARM_RADIUS * frame.shoulderHalf;
  const armInner = (limb: Limb, side: number, y: number): number | null => {
    const axisX = lineX(limb.axis, y);
    if (axisX === null || Math.sign(axisX - cx) !== side) return null;
    return Math.max(0, Math.abs(axisX - cx) - armRadius);
  };
  const rampStart = (inner: number, edge: number): number =>
    Math.max(0, Math.min(edge, inner - ARM_RAMP * armRadius));
  const presence = (limb: Limb, y: number): number =>
    smoothstep(limb.top - armRadius, limb.top + armRadius, y) *
    (1 - smoothstep(limb.bottom - armRadius, limb.bottom, y));
  /** 몸 밖에서 옮김 양을 0 으로 줄이는 거리. 기본 거리보다 옮김 양이 크면 그만큼 늘려 그물이 눌리지 않게 한다. */
  const fadeLength = (base: number, amount: number): number =>
    Math.max(base, FADE_PER_SHIFT * Math.abs(amount));
  // 「팔 굵기」 를 키우면 팔 안쪽 가장자리가 몸 쪽으로 팔 반폭의 그 몫만큼 나온다. 그만큼 팔을 더 벌린다.
  const thicken = Math.max(0, arm) * armRadius;
  const arms: ArmMotion[] = frame.arms.flatMap((limb) => {
    const side = Math.sign(limb.axis[0]!.x - cx);
    const topInner = armInner(limb, side, limb.top);
    if (side === 0 || topInner === null) return [];
    const a0 = core(side, topInner, rate(limb.top), torsoHalf(frame, limb.top), legsAt(limb.top));
    let theta = 0;
    for (let i = 1; i <= ARM_SAMPLES; i += 1) {
      const y = limb.top + ((limb.bottom - limb.top) * i) / ARM_SAMPLES;
      const inner = armInner(limb, side, y);
      if (inner === null) continue;
      const half = torsoHalf(frame, y);
      const start = rampStart(inner, coreEdge(side, y, half));
      const lowest = core(side, inner, rate(y), half, legsAt(y)) - (inner - start) * ARM_LAG + thicken;
      theta = Math.max(theta, (lowest - a0) / (y - limb.top));
    }
    return [{ limb, side, a0, theta }];
  });
  /** 한 높이에서 쓰는 값. 그물은 줄 단위로 점을 옮기므로 같은 높이 점들이 나눠 쓴다. */
  const rowAt = (y: number): BodyRow => {
    const e = rate(y);
    const half = torsoHalf(frame, y);
    const legs = legsAt(y);
    const sideRow = (side: number): BodySideRow => {
      const edge = coreEdge(side, y, half);
      const armRows = arms.flatMap((motion): ArmRow[] => {
        if (motion.side !== side) return [];
        const weight = presence(motion.limb, y);
        const inner = weight > 0 ? armInner(motion.limb, side, y) : null;
        if (inner === null) return [];
        const a = motion.a0 + motion.theta * (y - motion.limb.top);
        return [
          {
            weight,
            inner,
            outer: inner + armRadius * 2.1,
            start: rampStart(inner, edge),
            a,
            atInner: core(side, inner, e, half, legs),
            fade: fadeLength(TORSO_FADE * Math.max(half, frame.shoulderHalf), a),
          },
        ];
      });
      return { edge, fade: fadeLength(TORSO_FADE * half, core(side, edge, e, half, legs)), arms: armRows };
    };
    const thickness =
      arm === 0
        ? []
        : frame.arms.flatMap((limb) => {
            const axisX = lineX(limb.axis, y);
            if (axisX === null) return [];
            const reach = (limb.axis[1]!.y - limb.top) * 0.3;
            const weight =
              smoothstep(limb.top, limb.top + reach, y) *
              (1 - smoothstep(limb.bottom - armRadius, limb.bottom, y));
            return weight > 0 ? [{ axisX, weight }] : [];
          });
    return { e, half, legs, left: sideRow(-1), right: sideRow(1), thickness };
  };
  let rowY = Number.NaN;
  let row: BodyRow | null = null;
  const shift = (x: number, y: number): BodyShift => {
    if (!active) return { x: 0, y: 0 };
    if (row === null || y !== rowY) {
      row = rowAt(y);
      rowY = y;
    }
    const { e, half, legs } = row;
    const side = Math.sign(x - cx);
    let dx = 0;
    if (side !== 0) {
      const u = Math.abs(x - cx);
      const here = side < 0 ? row.left : row.right;
      const at = (v: number) => core(side, v, e, half, legs);
      let out = at(u) * (1 - smoothstep(here.edge, here.edge + here.fade, u));
      for (const armRow of here.arms) {
        let armOut: number;
        if (u <= armRow.inner) {
          armOut = at(u) + (armRow.a - armRow.atInner) * smoothstep(armRow.start, armRow.inner, u);
        } else if (u <= armRow.outer) {
          armOut = armRow.a;
        } else {
          armOut = armRow.a * (1 - smoothstep(armRow.outer, armRow.outer + armRow.fade, u));
        }
        out += (armOut - out) * armRow.weight;
      }
      dx = side * out;
    }
    for (const limb of row.thickness) {
      dx += limb.weight * limbShift(limb.axisX, armRadius, arm, x, null);
    }
    return { x: dx, y: legLengthShift(frame, leg, y) };
  };
  return {
    active,
    anchor: { x: cx, y: frame.ankleY },
    levels: [frame.shoulderY, frame.armpitY, frame.waistY, frame.hipY, frame.kneeY],
    shift,
  };
}
