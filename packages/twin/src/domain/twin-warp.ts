import { bodyWarpModel, type BodyWarp } from "./twin-body-warp";
import { faceWarpModel, type FaceWarp } from "./twin-face-warp";
import { clampTwinParams, type TwinParams } from "./twin-params";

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
   * 얼굴 둘레 상자(얼굴 변형이 닿는 범위)를 가로세로 몇 칸으로 더 나눌지. 없으면 고른 격자만 쓴다.
   * 눈, 코, 입 영역은 고른 격자 한 칸보다 작아서, 얼굴 둘레를 잘게 나눠야 변형이 꺾이지 않고 그려진다.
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

interface WarpModel {
  width: number;
  height: number;
  faceWarp: FaceWarp | null;
  body: BodyWarp | null;
  /** 늘려 맞추기의 기준점(비율 좌표). 몸 가운데 선과 발목 높이라 발이 바닥에서 뜨지 않는다. */
  anchor: TwinPoint;
  stretchX: number;
  stretchY: number;
}

/** 얼굴 점 가운데 가장 아래 점의 높이(화소). 몸 변형이 턱 아래부터 시작한다. */
function chinOf(landmarks: TwinLandmarks): number | null {
  const { height } = landmarks.image;
  let maxY = -Infinity;
  let count = 0;
  for (const point of landmarks.face) {
    const y = point[1];
    if (typeof y !== "number" || !Number.isFinite(y) || typeof point[0] !== "number") continue;
    if (!Number.isFinite(point[0])) continue;
    maxY = Math.max(maxY, y * height);
    count += 1;
  }
  return count > 1 ? maxY : null;
}

function buildModel(landmarks: TwinLandmarks, input: TwinParams): WarpModel {
  const params = clampTwinParams(input);
  const { width, height } = landmarks.image;
  const body = bodyWarpModel(landmarks.pose, width, height, chinOf(landmarks), params);
  return {
    width,
    height,
    faceWarp: faceWarpModel(landmarks.face, width, height, params),
    body,
    anchor: body ? { x: body.anchor.x / width, y: body.anchor.y / height } : { x: 0.5, y: 1 },
    stretchX: params.stretchX / 100,
    stretchY: params.stretchY / 100,
  };
}

/** 얼굴과 몸 변형의 옮김 양(화소). 늘려 맞추기 전이다. */
function shiftOf(model: WarpModel, px: number, py: number): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (model.faceWarp?.active) {
    const shift = model.faceWarp.shift(px, py);
    x += shift.x;
    y += shift.y;
  }
  if (model.body?.active) {
    const shift = model.body.shift(px, py);
    x += shift.x;
    y += shift.y;
  }
  return { x, y };
}

function warpOne(model: WarpModel, x: number, y: number): TwinPoint {
  const shift = shiftOf(model, x * model.width, y * model.height);
  const nx = shift.x === 0 ? x : x + shift.x / model.width;
  const ny = shift.y === 0 ? y : y + shift.y / model.height;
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
 * 얼굴 막대는 얼굴 점, 체형과 어깨 폭은 몸 점을 기준으로 옮기고, 늘려 맞추기는 마지막에 건다.
 * grid.face 를 주면 얼굴 둘레 상자 안에 선을 더 긋는다. cols, rows 는 그 선까지 센 칸 수다.
 */
export function warpMesh(landmarks: TwinLandmarks, params: TwinParams, grid: MeshGrid): TwinMesh {
  const model = buildModel(landmarks, params);
  const faceParts = grid.face === undefined ? 0 : gridSize(grid.face);
  const box = faceParts > 0 ? model.faceWarp?.box : undefined;
  const xs = box
    ? gridLines(gridSize(grid.cols), box.left / model.width, box.right / model.width, faceParts)
    : gridLines(gridSize(grid.cols), 0, 0, 0);
  const ys = box
    ? gridLines(gridSize(grid.rows), box.top / model.height, box.bottom / model.height, faceParts)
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

/** 오름차순 선 목록에서 value 가 든 칸 번호. 범위 밖이면 끝 칸이다. */
function cellOf(lines: readonly number[], value: number): number {
  let low = 0;
  let high = lines.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lines[mid]! <= value) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

/**
 * 사진 위 점을 그물과 같은 삼각형으로 옮긴다. 그물은 칸마다 왼쪽 위에서 오른쪽 아래 대각선으로 나눈 삼각형 둘이라,
 * 점이 든 삼각형의 세 꼭짓점이 옮겨진 자리를 무게중심 좌표로 섞는다. 그물 밖 점은 끝 칸을 늘려 옮긴다.
 * 트윈 그림 위에 겹쳐 그리는 옷이 트윈 그림과 같은 자리로 옮겨지게 하려는 것이다.
 * 체형 변형 함수로 바로 옮기면 트윈 그림의 칸 안 직선 보간과 몇 화소 어긋난다.
 */
export function pointsOnMesh(mesh: TwinMesh, points: readonly TwinPoint[]): TwinPoint[] {
  const stride = mesh.cols + 1;
  const xs = mesh.textures.slice(0, stride).map((point) => point.x);
  const ys = Array.from({ length: mesh.rows + 1 }, (_, row) => mesh.textures[row * stride]!.y);
  return points.map(({ x, y }) => {
    const col = cellOf(xs, x);
    const row = cellOf(ys, y);
    const u = (x - xs[col]!) / (xs[col + 1]! - xs[col]!);
    const v = (y - ys[row]!) / (ys[row + 1]! - ys[row]!);
    const topLeft = mesh.positions[row * stride + col]!;
    const topRight = mesh.positions[row * stride + col + 1]!;
    const bottomLeft = mesh.positions[(row + 1) * stride + col]!;
    const bottomRight = mesh.positions[(row + 1) * stride + col + 1]!;
    // 위 삼각형(왼쪽 위, 오른쪽 위, 오른쪽 아래)과 아래 삼각형(왼쪽 위, 오른쪽 아래, 왼쪽 아래)의 무게
    const [a, b, c, wa, wb, wc] =
      u >= v
        ? [topLeft, topRight, bottomRight, 1 - u, u - v, v]
        : [topLeft, bottomLeft, bottomRight, 1 - v, v - u, u];
    return { x: a.x * wa + b.x * wb + c.x * wc, y: a.y * wa + b.y * wb + c.y * wc };
  });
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

/**
 * 얼굴 점에 그물과 같은 변형을 건다. 꾸민 얼굴의 눈, 코, 입 자리를 잴 때 쓴다.
 * 점마다 x, y 만 바꾸고 셋째 값부터는 그대로 둔다.
 */
export function warpFace(landmarks: TwinLandmarks, params: TwinParams): number[][] {
  const model = buildModel(landmarks, params);
  return landmarks.face.map((point) => {
    const x = point[0];
    const y = point[1];
    if (typeof x !== "number" || typeof y !== "number") return [...point];
    const moved = warpOne(model, x, y);
    return [moved.x, moved.y, ...point.slice(2)];
  });
}

// 상자 가로세로에서 짚어 볼 점 수. 몸 이동은 높이와 자리마다 달라 상자 안을 고르게 짚어 가장 넓은 자리를 찾는다.
const BOX_SAMPLES = 16;
// 몸 가운데 선에서 이 거리(사진 폭 대비) 안의 점은 넓어진 비율을 재지 않는다. 0 에 가까운 거리로 나누지 않으려는 것이다.
const BOX_CENTER_GAP = 0.02;

/**
 * 꾸미지 않은 사진 몸 점으로 잡은 상자에 그물과 같은 변형을 건다. 「코디」 무대가 옷 그림을 꾸민 트윈에 놓을 때 쓴다.
 * 네 변의 점을 옮긴 뒤 모두 감싸는 상자를 낸다. 옷 그림은 상자에 통째로 늘려 그리므로, 몸이 넓어지는 높이에서는
 * 상자 안 몸 점이 몸 가운데 선에서 가장 크게 넓어진 비율만큼 옆 변을 민다. 그래야 옷 속 어깨와 골반이 트윈보다 안쪽에 남지 않는다.
 * 좁아진 체형이어도 원래 폭보다 좁아지지 않는 높이가 있으면 그 폭을 지킨다. 처음 값이면 상자가 그대로다.
 */
export function warpBox(landmarks: TwinLandmarks, params: TwinParams, box: TwinBox): TwinBox {
  const model = buildModel(landmarks, params);
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  let changed = false;
  const add = (point: TwinPoint, x: number, y: number) => {
    if (point.x !== x || point.y !== y) changed = true;
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  };
  const body = model.body;
  const cx = body ? body.anchor.x / model.width : 0.5;
  // 그 높이 상자 안 몸 점이 몸 가운데 선에서 가장 크게 넓어진 비율. 넓어지지 않으면 0 이다.
  const widestRate = (y: number): number => {
    if (!body?.active) return 0;
    let rate = 0;
    for (let i = 0; i <= BOX_SAMPLES; i += 1) {
      const x = box.x + (box.width * i) / BOX_SAMPLES;
      const from = x - cx;
      if (Math.abs(from) < BOX_CENTER_GAP) continue;
      const shift = body.shift(x * model.width, y * model.height);
      rate = Math.max(rate, shift.x / model.width / from);
    }
    return rate;
  };
  const widen = (y: number) => {
    const rate = widestRate(y);
    if (rate <= 0) return;
    const dy = body ? body.shift(cx * model.width, y * model.height).y / model.height : 0;
    for (const x of [box.x, box.x + box.width]) {
      add(stretch(model, cx + (x - cx) * (1 + rate), y + dy), x, y);
    }
  };
  for (let i = 0; i <= BOX_SAMPLES; i += 1) {
    const t = i / BOX_SAMPLES;
    const y = box.y + box.height * t;
    const x = box.x + box.width * t;
    add(warpOne(model, box.x, y), box.x, y);
    add(warpOne(model, box.x + box.width, y), box.x + box.width, y);
    add(warpOne(model, x, box.y), x, box.y);
    add(warpOne(model, x, box.y + box.height), x, box.y + box.height);
    widen(y);
  }
  // 이동률이 꺾이는 어깨, 허리, 골반 같은 높이는 고르게 짚은 점 사이에 들 수 있어 따로 짚는다.
  for (const level of body?.levels ?? []) {
    const y = level / model.height;
    if (y >= box.y && y <= box.y + box.height) widen(y);
  }
  // 옮긴 점이 없으면 감싸는 상자를 다시 계산하며 생기는 소수 오차 없이 그대로 낸다.
  if (!changed) return { ...box };
  return { x: left, y: top, width: right - left, height: bottom - top };
}
