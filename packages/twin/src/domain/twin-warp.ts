import { BODY_PRESET_SHAPES, clampTwinParams, type TwinParams } from "./twin-params";

/** 점 하나. 좌표는 트윈 사진 대비 0~1 비율이고 원점은 왼쪽 위다. */
export interface TwinPoint {
  x: number;
  y: number;
}

/** 사진 대비 0~1 비율의 상자. 원점은 왼쪽 위다. */
export interface TwinBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** landmarks.json 의 점 목록. 점마다 [x, y, …] 이고 셋째 값부터는 그대로 둔다. */
export type LandmarkPoints = readonly (readonly number[])[];

/** 트윈 사진의 크기와 얼굴 점(MediaPipe Face Mesh 478점), 몸 점(MediaPipe Pose 33점). */
export interface TwinLandmarks {
  image: { width: number; height: number };
  face: LandmarkPoints;
  pose: LandmarkPoints;
}

/** 사진을 나눌 격자 칸 수 */
export interface MeshGrid {
  cols: number;
  rows: number;
  /**
   * 얼굴 둘레 상자(얼굴 폭 변형이 닿는 범위)를 가로세로 몇 칸으로 더 나눌지. 없으면 고른 격자만 쓴다.
   * 눈 변형 반경은 고른 격자 한 칸보다 작아서, 얼굴 둘레를 잘게 나눠야 눈 크기가 그림에 드러난다.
   */
  face?: number;
}

/**
 * 사진을 격자로 나눈 그물. 꼭짓점은 줄마다 왼쪽에서 오른쪽, 위 줄부터 아래 줄 순서다.
 * textures 는 사진에서 가져올 자리, positions 는 옮긴 뒤 그릴 자리, indices 는 삼각형 세 꼭짓점 번호다.
 */
export interface TwinMesh {
  cols: number;
  rows: number;
  textures: TwinPoint[];
  positions: TwinPoint[];
  indices: number[];
}

// 막대 한 칸이 바꾸는 비율. 막대 끝(±5)에서 얼굴 폭 ±15%, 눈 ±40%, 어깨 ±15% 다.
const FACE_WIDTH_PER_STEP = 0.03;
const EYE_SIZE_PER_STEP = 0.08;
const SHOULDER_PER_STEP = 0.03;

// Face Mesh 눈꼬리 점 번호. 양쪽 눈 중심과 크기를 잡는다.
const EYE_CORNERS: readonly (readonly [number, number])[] = [
  [33, 133],
  [362, 263],
];

// Pose 점 번호
const POSE = {
  nose: 0,
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  if (!(edge1 > edge0)) return value >= edge1 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 두 값 사이를 부드럽게 잇는다. at 이 from 이하면 a, to 이상이면 b 다. */
const blend = (a: number, b: number, from: number, to: number, at: number): number =>
  a + (b - a) * smoothstep(from, to, at);

interface Px {
  x: number;
  y: number;
}

function pointAt(points: LandmarkPoints, index: number, width: number, height: number): Px | null {
  const value = points[index];
  const x = value?.[0];
  const y = value?.[1];
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return { x: x * width, y: y * height };
}

interface FaceModel {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
  chinY: number;
  scale: number;
}

interface EyeModel {
  cx: number;
  cy: number;
  radius: number;
  scale: number;
}

interface BodyModel {
  cx: number;
  halfW: number;
  chinY: number;
  shoulderY: number;
  waistY: number;
  hipY: number;
  ankleY: number;
  shoulder: number;
  waist: number;
  hip: number;
}

interface WarpModel {
  width: number;
  height: number;
  face: FaceModel | null;
  eyes: EyeModel[];
  body: BodyModel | null;
  /** 늘려 맞추기의 기준점(비율 좌표). 몸 가운데 선과 발목 높이라 발이 바닥에서 뜨지 않는다. */
  anchor: TwinPoint;
  stretchX: number;
  stretchY: number;
}

function faceModel(landmarks: TwinLandmarks, params: TwinParams): FaceModel | null {
  const { width, height } = landmarks.image;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < landmarks.face.length; i += 1) {
    const p = pointAt(landmarks.face, i, width, height);
    if (!p) continue;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  if (!(maxX > minX && maxY > minY)) return null;
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    halfW: (maxX - minX) / 2,
    halfH: (maxY - minY) / 2,
    chinY: maxY,
    scale: params.faceWidth * FACE_WIDTH_PER_STEP,
  };
}

function eyeModels(landmarks: TwinLandmarks, params: TwinParams): EyeModel[] {
  const { width, height } = landmarks.image;
  const eyes: EyeModel[] = [];
  for (const [a, b] of EYE_CORNERS) {
    const p = pointAt(landmarks.face, a, width, height);
    const q = pointAt(landmarks.face, b, width, height);
    if (!p || !q) continue;
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    if (!(span > 0)) continue;
    eyes.push({
      cx: (p.x + q.x) / 2,
      cy: (p.y + q.y) / 2,
      radius: span * 1.5,
      scale: params.eyeSize * EYE_SIZE_PER_STEP,
    });
  }
  return eyes;
}

function bodyModel(
  landmarks: TwinLandmarks,
  params: TwinParams,
  face: FaceModel | null,
): BodyModel | null {
  const { width, height } = landmarks.image;
  const at = (index: number) => pointAt(landmarks.pose, index, width, height);
  const ls = at(POSE.leftShoulder);
  const rs = at(POSE.rightShoulder);
  const lh = at(POSE.leftHip);
  const rh = at(POSE.rightHip);
  const la = at(POSE.leftAnkle);
  const ra = at(POSE.rightAnkle);
  const nose = at(POSE.nose);
  if (!ls || !rs || !lh || !rh || !la || !ra) return null;
  const shoulderY = (ls.y + rs.y) / 2;
  const hipY = (lh.y + rh.y) / 2;
  const ankleY = (la.y + ra.y) / 2;
  const halfShoulder = Math.abs(ls.x - rs.x) / 2;
  if (!(hipY > shoulderY && ankleY > hipY && halfShoulder > 0)) return null;
  // 얼굴 점이 없으면 코와 어깨 사이 중간을 턱으로 본다.
  const chinY = Math.min(face?.chinY ?? (nose ? (nose.y + shoulderY) / 2 : shoulderY), shoulderY);
  const shape = BODY_PRESET_SHAPES[params.bodyPreset];
  return {
    cx: (ls.x + rs.x + lh.x + rh.x) / 4,
    halfW: halfShoulder * 1.5,
    chinY,
    shoulderY,
    waistY: shoulderY + (hipY - shoulderY) * 0.6,
    hipY,
    ankleY,
    shoulder: shape.shoulder * (1 + params.shoulderWidth * SHOULDER_PER_STEP),
    waist: shape.waist,
    hip: shape.hip,
  };
}

function buildModel(landmarks: TwinLandmarks, input: TwinParams): WarpModel {
  const params = clampTwinParams(input);
  const { width, height } = landmarks.image;
  const face = faceModel(landmarks, params);
  const body = bodyModel(landmarks, params, face);
  return {
    width,
    height,
    face,
    eyes: eyeModels(landmarks, params),
    body,
    anchor: body ? { x: body.cx / width, y: body.ankleY / height } : { x: 0.5, y: 1 },
    stretchX: params.stretchX / 100,
    stretchY: params.stretchY / 100,
  };
}

/** 그 높이에서 몸을 좌우로 늘이는 배율. 턱 위와 발목 아래는 1 이다. */
function bodyFactor(body: BodyModel, y: number): number {
  if (y <= body.shoulderY) return blend(1, body.shoulder, body.chinY, body.shoulderY, y);
  if (y <= body.waistY) return blend(body.shoulder, body.waist, body.shoulderY, body.waistY, y);
  if (y <= body.hipY) return blend(body.waist, body.hip, body.waistY, body.hipY, y);
  return blend(body.hip, 1, body.hipY, body.ankleY, y);
}

// 각 변형은 화소 단위 옮김 양을 낸다. 영향 범위 밖으로 갈수록 0 으로 줄어 가장자리가 찢어지지 않는다.
// 바꿀 값이 0 이면 옮김 양이 정확히 0 이라 처음 값에서는 점이 그대로다.

function faceShift(face: FaceModel, x: number, y: number): number {
  if (face.scale === 0) return 0;
  const r = Math.hypot((x - face.cx) / face.halfW, (y - face.cy) / face.halfH);
  return face.scale * (x - face.cx) * (1 - smoothstep(1, 2, r));
}

function eyeShift(eye: EyeModel, x: number, y: number): Px {
  if (eye.scale === 0) return { x: 0, y: 0 };
  const dx = x - eye.cx;
  const dy = y - eye.cy;
  const t2 = (dx * dx + dy * dy) / (eye.radius * eye.radius);
  if (t2 >= 1) return { x: 0, y: 0 };
  const weight = eye.scale * (1 - t2) * (1 - t2);
  return { x: dx * weight, y: dy * weight };
}

function bodyShift(body: BodyModel, x: number, y: number): number {
  const factor = bodyFactor(body, y);
  if (factor === 1) return 0;
  const u = Math.abs(x - body.cx) / body.halfW;
  return (factor - 1) * (x - body.cx) * (1 - smoothstep(1, 2, u));
}

function warpOne(model: WarpModel, x: number, y: number): TwinPoint {
  const px = x * model.width;
  const py = y * model.height;
  let shiftX = 0;
  let shiftY = 0;
  if (model.face) shiftX += faceShift(model.face, px, py);
  for (const eye of model.eyes) {
    const shift = eyeShift(eye, px, py);
    shiftX += shift.x;
    shiftY += shift.y;
  }
  if (model.body) shiftX += bodyShift(model.body, px, py);
  const nx = shiftX === 0 ? x : x + shiftX / model.width;
  const ny = shiftY === 0 ? y : y + shiftY / model.height;
  return stretch(model, nx, ny);
}

function stretch(model: WarpModel, x: number, y: number): TwinPoint {
  return {
    x: model.stretchX === 1 ? x : model.anchor.x + (x - model.anchor.x) * model.stretchX,
    y: model.stretchY === 1 ? y : model.anchor.y + (y - model.anchor.y) * model.stretchY,
  };
}

function gridSize(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

/** 0~1 사이를 고르게 나눈 선에 [from, to] 를 parts 칸으로 나눈 선을 더해 차례대로 낸다. */
function gridLines(count: number, from: number, to: number, parts: number): number[] {
  const lines = new Set<number>();
  for (let i = 0; i <= count; i += 1) lines.add(i / count);
  const low = Math.max(0, from);
  const high = Math.min(1, to);
  if (parts > 0 && high > low) {
    for (let i = 0; i <= parts; i += 1) lines.add(low + ((high - low) * i) / parts);
  }
  // 고른 선과 거의 겹치는 선은 하나만 남겨 납작한 삼각형을 만들지 않는다.
  const sorted = [...lines].sort((a, b) => a - b);
  const minGap = 1e-6;
  return sorted.filter((value, index) => index === 0 || value - sorted[index - 1]! > minGap);
}

/**
 * 트윈 사진을 grid 칸으로 나눈 그물의 꼭짓점을 막대 값대로 옮긴다.
 * 얼굴 폭과 눈 크기는 얼굴 점, 체형과 어깨 폭은 몸 점을 기준으로 옮기고, 늘려 맞추기는 마지막에 건다.
 * grid.face 를 주면 얼굴 둘레 상자 안에 선을 더 긋는다. cols, rows 는 그 선까지 센 칸 수다.
 */
export function warpMesh(landmarks: TwinLandmarks, params: TwinParams, grid: MeshGrid): TwinMesh {
  const model = buildModel(landmarks, params);
  const faceParts = grid.face === undefined ? 0 : gridSize(grid.face);
  const face = faceParts > 0 ? model.face : null;
  const xs = face
    ? gridLines(
        gridSize(grid.cols),
        (face.cx - 2 * face.halfW) / model.width,
        (face.cx + 2 * face.halfW) / model.width,
        faceParts,
      )
    : gridLines(gridSize(grid.cols), 0, 0, 0);
  const ys = face
    ? gridLines(
        gridSize(grid.rows),
        (face.cy - 2 * face.halfH) / model.height,
        (face.cy + 2 * face.halfH) / model.height,
        faceParts,
      )
    : gridLines(gridSize(grid.rows), 0, 0, 0);
  const cols = xs.length - 1;
  const rows = ys.length - 1;
  const textures: TwinPoint[] = [];
  const positions: TwinPoint[] = [];
  for (const y of ys) {
    for (const x of xs) {
      textures.push({ x, y });
      positions.push(warpOne(model, x, y));
    }
  }
  const indices: number[] = [];
  const stride = cols + 1;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const topLeft = r * stride + c;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + stride;
      const bottomRight = bottomLeft + 1;
      indices.push(topLeft, topRight, bottomRight, topLeft, bottomRight, bottomLeft);
    }
  }
  return { cols, rows, textures, positions, indices };
}

/**
 * 몸 점에 그물과 같은 변형을 건다. 「코디」 무대가 옷 자리를 꾸민 트윈에 맞춰 잡을 때 쓴다.
 * 점마다 x, y 만 바꾸고 셋째 값부터는 그대로 둔다.
 */
export function warpPose(landmarks: TwinLandmarks, params: TwinParams): number[][] {
  const model = buildModel(landmarks, params);
  return landmarks.pose.map((point) => {
    const x = point[0];
    const y = point[1];
    if (typeof x !== "number" || typeof y !== "number") return [...point];
    const moved = warpOne(model, x, y);
    return [moved.x, moved.y, ...point.slice(2)];
  });
}

// 상자 네 변에서 옮겨 볼 점 수. 몸 폭 배율은 높이마다 달라 변마다 고르게 짚어 가장 넓은 자리를 찾는다.
const BOX_SAMPLES = 16;

/**
 * 꾸미지 않은 사진 몸 점으로 잡은 상자에 그물과 같은 변형을 건다. 「코디」 무대가 옷 그림을 꾸민 트윈에 놓을 때 쓴다.
 * 네 변의 점을 옮긴 뒤 모두 감싸는 상자를 낸다. 상자 높이 안에서 몸 가운데가 가장 넓어진 배율만큼 넓어지고,
 * 좁아진 체형이어도 원래 폭보다 좁아지지 않는 높이가 있으면 그 폭을 지킨다. 처음 값이면 상자가 그대로다.
 */
export function warpBox(landmarks: TwinLandmarks, params: TwinParams, box: TwinBox): TwinBox {
  const model = buildModel(landmarks, params);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let changed = false;
  const add = (x: number, y: number) => {
    const moved = warpOne(model, x, y);
    if (moved.x !== x || moved.y !== y) changed = true;
    left = Math.min(left, moved.x);
    right = Math.max(right, moved.x);
    top = Math.min(top, moved.y);
    bottom = Math.max(bottom, moved.y);
  };
  // 몸이 넓어지는 높이에서는 상자 옆 변을 몸 가운데 배율 그대로 민다. 그물은 몸 바깥으로 갈수록 덜 밀어서,
  // 변의 점만 옮기면 늘린 옷 그림 속 어깨와 골반이 트윈 어깨와 골반보다 덜 벌어진다.
  const widen = (x: number, y: number) => {
    const body = model.body;
    if (!body) return;
    const factor = bodyFactor(body, y * model.height);
    if (factor <= 1) return;
    const px = body.cx + (x * model.width - body.cx) * factor;
    const moved = stretch(model, px / model.width, y);
    changed = true;
    left = Math.min(left, moved.x);
    right = Math.max(right, moved.x);
  };
  for (let i = 0; i <= BOX_SAMPLES; i += 1) {
    const t = i / BOX_SAMPLES;
    const y = box.y + box.height * t;
    const x = box.x + box.width * t;
    add(box.x, y);
    add(box.x + box.width, y);
    add(x, box.y);
    add(x, box.y + box.height);
    widen(box.x, y);
    widen(box.x + box.width, y);
  }
  // 배율이 꺾이는 어깨, 허리, 골반 높이는 고르게 짚은 점 사이에 들 수 있어 따로 짚는다.
  const body = model.body;
  if (body) {
    for (const py of [body.shoulderY, body.waistY, body.hipY]) {
      const y = py / model.height;
      if (y < box.y || y > box.y + box.height) continue;
      widen(box.x, y);
      widen(box.x + box.width, y);
    }
  }
  // 옮긴 점이 없으면 감싸는 상자를 다시 계산하며 생기는 소수 오차 없이 그대로 낸다.
  if (!changed) return { ...box };
  return { x: left, y: top, width: right - left, height: bottom - top };
}
