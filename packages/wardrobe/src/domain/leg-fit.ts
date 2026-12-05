import type { Rect } from "./geometry";
import type { PosePoints } from "./placement";

/**
 * 옷 그림의 불투명도 격자. 그림을 줄여 읽은 값이고, alpha 는 왼쪽 위부터 줄마다 한 칸에 한 바이트(0~255)다.
 */
export interface AlphaGrid {
  width: number;
  height: number;
  alpha: Uint8Array;
}

/** 알파 줄에서 투명한 틈으로 갈린 덩어리 하나. 가운데와 폭은 그림 폭에 대한 비율이다 */
export interface LegRun {
  center: number;
  width: number;
}

/**
 * 다리 맞춤 결과. 옷 그림을 split(그림 폭 비율)에서 둘로 갈라 무릎 줄에서 왼쪽 절반은 left 만큼, 오른쪽 절반은
 * right 만큼 가로로 옮긴다. left, right 는 옷 상자 폭에 대한 비율이다(오른쪽이 +).
 * crotch(가랑이 줄)와 knee(무릎 줄)는 그림 높이 비율이다. 가랑이 위는 옮기지 않고, 가랑이에서 무릎까지 점점 옮긴다.
 */
export interface LegFit {
  split: number;
  left: number;
  right: number;
  crotch: number;
  knee: number;
}

/** 띠 한쪽 절반을 옮기는 거리. 띠 위 끝 줄에서 from, 아래 끝 줄에서 to 이고 그 사이는 고르게 늘어난다 */
export interface LegShift {
  from: number;
  to: number;
}

/** 옷 그림의 가로 띠 하나. top, bottom 은 그림 높이 비율, left, right 는 두 절반을 옮기는 거리(상자 폭 비율)다 */
export interface LegBand {
  top: number;
  bottom: number;
  left: LegShift;
  right: LegShift;
}

/** 이 값보다 불투명한 칸을 옷으로 본다 */
const OPAQUE = 127;
/** 그림 폭의 이 몫보다 좁은 덩어리는 가장자리 번짐으로 보고 세지 않는다 */
const MIN_RUN = 0.02;
/** 재는 줄이 그림 위아래 끝에서 이만큼(그림 높이 비율) 안쪽에 들어야 한다 */
const ROW_MARGIN = 0.05;
/** 덩어리 폭이 트윈 다리 간격의 이 배를 넘으면 넓은 바지로 보고 맞추지 않는다 */
const WIDE_LEG = 1.4;
/** 무릎, 발목 높이와 같은 줄로 보는 오차 */
const EPSILON = 1e-6;
/** 한쪽 절반을 옮기는 거리의 상한. 옷 두 다리 간격에 대한 비율이다 */
const MAX_SHIFT = 0.25;

/** 알파 줄(그림 높이 비율 row)의 덩어리들. 왼쪽부터다 */
export function legRuns(grid: AlphaGrid, row: number): LegRun[] {
  if (grid.width <= 0 || grid.height <= 0 || row < 0 || row > 1) return [];
  const y = Math.min(grid.height - 1, Math.round(row * (grid.height - 1)));
  const runs: LegRun[] = [];
  let start = -1;
  for (let x = 0; x <= grid.width; x += 1) {
    const opaque = x < grid.width && (grid.alpha[y * grid.width + x] ?? 0) > OPAQUE;
    if (opaque && start < 0) start = x;
    if (!opaque && start >= 0) {
      const width = (x - start) / grid.width;
      if (width >= MIN_RUN) runs.push({ center: (start + x) / 2 / grid.width, width });
      start = -1;
    }
  }
  return runs;
}

const at = (pose: PosePoints, index: number) => ({
  x: pose[index]?.[0] ?? Number.NaN,
  y: pose[index]?.[1] ?? Number.NaN,
});

/**
 * 하의와 다리 액세서리의 두 다리를 트윈 무릎, 발목 간격에 맞춘다. 맞추지 않으면 null 이다.
 * frame 은 옷 그림을 꼭 맞게 그릴 상자(사진 비율 좌표), pose 는 꾸미지 않은 사진 몸 점이다.
 * 재는 줄의 덩어리가 꼭 둘이고 넓은 바지가 아니어야 한다. 덩어리 폭은 옮기기 전 값을 사진 폭 비율로 견준다.
 * 그림을 반으로 갈라 옮기므로 다리 덩어리 폭은 그대로다.
 */
export function fitLegs(frame: Rect, grid: AlphaGrid, pose: PosePoints): LegFit | null {
  if (frame.width <= 0 || frame.height <= 0) return null;
  const knees = [at(pose, 25), at(pose, 26)].sort((a, b) => a.x - b.x);
  const ankles = [at(pose, 27), at(pose, 28)].sort((a, b) => a.x - b.x);
  const kneeY = ((knees[0]?.y ?? 0) + (knees[1]?.y ?? 0)) / 2;
  const ankleY = ((ankles[0]?.y ?? 0) + (ankles[1]?.y ?? 0)) / 2;
  if (!Number.isFinite(kneeY) || !Number.isFinite(ankleY) || ankleY <= kneeY) return null;
  // 무릎 높이에서 잰다. 그 줄이 그림 밖이면 무릎과 발목 사이에서 그림 안쪽 끝 줄로 당긴다(레그워머).
  // 무릎과 발목을 함께 재어 평균하면, 발목이 모인 트윈에서 넓적다리 자리가 안쪽으로 쏠린다.
  const top = frame.y + frame.height * ROW_MARGIN;
  const bottom = frame.y + frame.height * (1 - ROW_MARGIN);
  const y = Math.min(bottom, Math.max(top, kneeY));
  if (y < kneeY - EPSILON || y > ankleY + EPSILON) return null;
  const t = Math.max(0, (y - kneeY) / (ankleY - kneeY));
  const lerp = (i: 0 | 1) => (knees[i]?.x ?? 0) + ((ankles[i]?.x ?? 0) - (knees[i]?.x ?? 0)) * t;
  const twinLeft = lerp(0);
  const twinRight = lerp(1);
  const runs = legRuns(grid, (y - frame.y) / frame.height);
  const [a, b] = runs;
  if (runs.length !== 2 || !a || !b) return null;
  if (Math.max(a.width, b.width) * frame.width > (twinRight - twinLeft) * WIDE_LEG) return null;
  const limit = (b.center - a.center) * MAX_SHIFT;
  const clamp = (value: number) => Math.min(limit, Math.max(-limit, value));
  const knee = (y - frame.y) / frame.height;
  return {
    split: (a.center + a.width / 2 + b.center - b.width / 2) / 2,
    left: clamp((twinLeft - frame.x) / frame.width - a.center),
    right: clamp((twinRight - frame.x) / frame.width - b.center),
    crotch: crotchRow(grid, knee),
    knee,
  };
}

/** 무릎 줄에서 위로 올라가며 덩어리가 둘인 줄이 끊기는 곳. 그 줄의 위 끝(그림 높이 비율)이다 */
function crotchRow(grid: AlphaGrid, knee: number): number {
  let y = Math.min(grid.height - 1, Math.round(knee * (grid.height - 1)));
  while (y > 0 && legRuns(grid, (y - 1) / (grid.height - 1)).length === 2) y -= 1;
  return y / grid.height;
}

/**
 * 그리기에 쓸 가로 띠들. 위부터 가랑이 위, 가랑이에서 무릎, 무릎 아래다. 높이가 0 인 띠는 뺀다.
 * 가랑이 위 띠는 옮기지 않아 허리와 골반이 제자리에 남고 두 절반 사이에 틈이 없다.
 * 가랑이에서 무릎까지는 줄마다 옮기는 거리를 고르게 늘리고(기울여 그린다), 무릎 아래는 left, right 를 다 옮긴다.
 */
export function legBands(fit: LegFit): LegBand[] {
  const crotch = Math.max(0, Math.min(fit.crotch, fit.knee));
  const knee = Math.min(1, fit.knee);
  const still = { from: 0, to: 0 };
  const bands: LegBand[] = [
    { top: 0, bottom: crotch, left: still, right: still },
    {
      top: crotch,
      bottom: knee,
      left: { from: 0, to: fit.left },
      right: { from: 0, to: fit.right },
    },
    {
      top: knee,
      bottom: 1,
      left: { from: fit.left, to: fit.left },
      right: { from: fit.right, to: fit.right },
    },
  ];
  return bands.filter((band) => band.bottom > band.top);
}
