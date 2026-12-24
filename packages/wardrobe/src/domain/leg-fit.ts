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
  /** 두 다리를 트윈 다리 폭까지 늘리는 거리. 위 줄부터다. 없으면 폭을 그대로 둔다 */
  widen?: readonly LegWiden[];
}

/**
 * 트윈 사진에서 두 다리가 차지하는 자리. rows 는 top 부터 step 간격의 줄마다
 * [왼다리 왼끝, 왼다리 오른끝, 오른다리 왼끝, 오른다리 오른끝]이고 모두 사진 비율이다.
 */
export interface LegOutline {
  top: number;
  step: number;
  rows: readonly LegEdges[];
}

/** 두 다리의 네 끝. 사진 왼쪽부터 왼다리 바깥, 왼다리 안쪽, 오른다리 안쪽, 오른다리 바깥이다 */
export type LegEdges = readonly [number, number, number, number];

/** 옷 그림 한 줄(그림 높이 비율 row)에서 옷 다리의 네 끝 자리(그림 폭 비율)와, 그 끝을 바깥쪽으로 늘리는 거리(상자 폭 비율, 0 이상) */
export interface LegWiden {
  row: number;
  edges: LegEdges;
  grow: LegEdges;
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
/** 두 다리 사이 틈으로 보는 가장 좁은 폭(그림 폭 비율). 스타킹 가운데 봉제선은 이보다 좁다 */
const MIN_GAP = 0.04;
/** 재는 줄이 그림 위아래 끝에서 이만큼(그림 높이 비율) 안쪽에 들어야 한다 */
const ROW_MARGIN = 0.05;
/** 덩어리 폭이 트윈 다리 간격의 이 배를 넘으면 넓은 바지로 보고 맞추지 않는다 */
const WIDE_LEG = 1.4;
/** 무릎, 발목 높이와 같은 줄로 보는 오차 */
const EPSILON = 1e-6;
/** 한쪽 절반을 옮기는 거리의 상한. 옷 두 다리 간격에 대한 비율이다 */
const MAX_SHIFT = 0.25;

/** 그림 위아래 끝에서 이만큼(그림 높이 비율)은 폭을 재지 않는다. 밑단 모서리만 걸린 줄을 좁은 옷으로 읽지 않는다 */
const HEM_MARGIN = 0.03;
/** 트윈 다리 폭에 맞춰 늘릴 줄 수. 그림 높이를 고르게 나눈다 */
const WIDEN_ROWS = 128;
/** 가장자리 흐림으로 살이 비치지 않게 트윈 다리 끝보다 더 덮는 폭(사진 폭 비율) */
const COVER_MARGIN = 0.0015;
/** 다리 하나를 늘리는 거리의 상한. 옷 다리 폭에 대한 비율이다 */
const MAX_WIDEN = 1;
/** 늘리는 거리가 줄을 따라 바뀌는 빠르기의 상한. 사진 높이 1 에 사진 폭 몇 배까지 바뀌나 */
const WIDEN_SLOPE = 0.4;
/** 늘리는 거리를 앞뒤로 고르게 펴는 폭(사진 높이 비율). 좁으면 그림 칸 단위 어긋남이 가장자리에 물결로 보인다 */
const SMOOTH_REACH = 0.03;
/** 가랑이에서는 두 다리 안쪽이 붙어 있어 0 에서 시작한다. 안쪽 끝이 벌어지는 빠르기의 상한이다 */
const CROTCH_SLOPE = 1;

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
 * 그림을 반으로 갈라 옮긴다. outline 이 있으면 트윈 다리보다 좁은 줄을 트윈 다리 끝까지 늘리고, 없으면 폭은 그대로다.
 */
export function fitLegs(
  frame: Rect,
  grid: AlphaGrid,
  pose: PosePoints,
  outline?: LegOutline | null,
): LegFit | null {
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
  const split = (a.center + a.width / 2 + b.center - b.width / 2) / 2;
  const fit: LegFit = {
    split,
    left: clamp((twinLeft - frame.x) / frame.width - a.center),
    right: clamp((twinRight - frame.x) / frame.width - b.center),
    crotch: crotchRow(grid, knee, split),
    knee,
  };
  return outline ? { ...fit, widen: widenRows(frame, grid, fit, outline) } : fit;
}

/** 네 끝을 바깥쪽으로 늘릴 때 가로 방향 */
const OUTWARD: LegEdges = [-1, 1, -1, 1];

const mapEdges = (edges: LegEdges, make: (edge: number, index: number) => number): LegEdges => [
  make(edges[0], 0),
  make(edges[1], 1),
  make(edges[2], 2),
  make(edges[3], 3),
];

/** 가르는 자리 양쪽에서 옷이 시작하고 끝나는 자리. 다리 안의 무늬 구멍은 세지 않는다. 한쪽이라도 비면 null 이다 */
function garmentEdges(grid: AlphaGrid, row: number, split: number): LegEdges | null {
  const y = Math.min(grid.height - 1, Math.round(row * (grid.height - 1)));
  const span = (from: number, to: number): [number, number] | null => {
    let first = -1;
    let last = -1;
    for (let x = from; x < to; x += 1) {
      if ((grid.alpha[y * grid.width + x] ?? 0) <= OPAQUE) continue;
      if (first < 0) first = x;
      last = x + 1;
    }
    return first < 0 ? null : [first / grid.width, last / grid.width];
  };
  const cut = Math.round(split * grid.width);
  const left = span(0, cut);
  const right = span(cut, grid.width);
  return left && right ? [...left, ...right] : null;
}

/** 사진 높이 y 에서 트윈 다리의 네 끝. 윤곽이 없는 높이면 null 이다 */
function outlineAt(outline: LegOutline, y: number): LegEdges | null {
  const at = (y - outline.top) / outline.step;
  const index = Math.floor(at + EPSILON);
  const row = outline.rows[index];
  if (at < -EPSILON || !row) return null;
  const next = outline.rows[index + 1];
  const t = Math.max(0, at - index);
  if (!next) return t <= EPSILON ? row : null;
  return mapEdges(row, (edge, i) => edge + ((next[i] ?? edge) - edge) * t);
}

/** 그 높이(그림 높이 비율 row)에서 절반을 옮기는 거리(상자 폭 비율). 띠 위 끝 from 에서 아래 끝 to 로 고르게 바뀐다 */
export function legShiftAt(bands: readonly LegBand[], side: "left" | "right", row: number): number {
  const band = bands.find((b) => row <= b.bottom) ?? bands[bands.length - 1];
  if (!band) return 0;
  const shift = band[side];
  const t = band.bottom > band.top ? (row - band.top) / (band.bottom - band.top) : 0;
  return shift.from + (shift.to - shift.from) * Math.min(1, Math.max(0, t));
}

/**
 * 줄마다 옷 다리의 네 끝을 트윈 다리 끝까지 늘리는 거리. 이미 다리를 덮은 끝은 늘리지 않고, 줄이지도 않는다.
 * 줄마다 다르게 늘리면 옷 가장자리가 울퉁불퉁해지므로 이웃 줄과 고르게 편다(smoothCover).
 */
function widenRows(
  frame: Rect,
  grid: AlphaGrid,
  fit: LegFit,
  outline: LegOutline,
): readonly LegWiden[] {
  const bands = legBands(fit);
  const rows = Array.from({ length: WIDEN_ROWS + 1 }, (_, i) => {
    const row = i / WIDEN_ROWS;
    const found = garmentEdges(grid, row, fit.split);
    // 가랑이 위는 두 절반이 붙어 있다. 안쪽 끝을 가르는 자리에 꼭 맞춰야 바깥을 늘려도 이음매가 벌어지지 않는다.
    const edges: LegEdges | null =
      found && row <= fit.crotch ? [found[0], fit.split, fit.split, found[3]] : found;
    const legs = outlineAt(outline, frame.y + row * frame.height);
    const hem = row < HEM_MARGIN || row > 1 - HEM_MARGIN;
    if (!edges || !legs || hem || row < fit.crotch) return { row, edges, need: NO_GROW };
    const shifts = [legShiftAt(bands, "left", row), legShiftAt(bands, "right", row)] as const;
    const need = mapEdges(edges, (edge, k) => {
      const x = frame.x + (edge + shifts[k < 2 ? 0 : 1]) * frame.width;
      return Math.max(0, (OUTWARD[k] ?? 0) * ((legs[k] ?? x) - x) + COVER_MARGIN);
    });
    // 다리마다 두 끝을 늘리는 거리의 합을 상한에 맞춘다.
    const scales = ([0, 2] as const).map((k) => {
      const total = (need[k] ?? 0) + (need[k + 1] ?? 0);
      const limit = MAX_WIDEN * ((edges[k + 1] ?? 0) - edges[k]) * frame.width;
      return total > limit ? limit / total : 1;
    });
    return { row, edges, need: mapEdges(need, (value, k) => value * (scales[k < 2 ? 0 : 1] ?? 1)) };
  });
  const smooth = ([0, 1, 2, 3] as const).map((k) =>
    smoothCover(
      rows.map((item) => item.need[k]),
      frame.height / WIDEN_ROWS,
    ),
  );
  return rows.flatMap(({ row, edges }, i) => {
    if (!edges) return [];
    const grow = mapEdges(NO_GROW, (_, k) => {
      const cover = smooth[k]?.[i] ?? 0;
      // 그림 위 끝부터 두 다리인 레그워머는 붙은 자리가 없다.
      const joined = fit.crotch > 0 && (k === 1 || k === 2);
      const limit = CROTCH_SLOPE * Math.max(0, row - fit.crotch) * frame.height;
      return (joined ? Math.min(cover, limit) : cover) / frame.width;
    });
    return [{ row, edges, grow }];
  });
}

/**
 * 줄마다 늘려야 하는 거리(need)를 모두 덮으면서 매끈하게 이어지는 거리로 바꾼다. step 은 줄 간격(사진 높이 비율)이다.
 * 이웃 줄로 WIDEN_SLOPE 만큼씩 줄여 가고, 앞뒤 SMOOTH_REACH 안의 가장 큰 값으로 부풀린 뒤 같은 폭으로 평균한다.
 * 평균에 드는 값이 모두 그 줄의 need 이상이라 평균한 값도 need 보다 작아지지 않는다.
 */
function smoothCover(need: readonly number[], step: number): number[] {
  const reach = Math.max(1, Math.round(SMOOTH_REACH / step));
  const near = (values: readonly number[], i: number) =>
    values.slice(Math.max(0, i - reach), i + reach + 1);
  const spread = need.map((_, i) => Math.max(...near(need, i)));
  // 위에서 아래로, 아래에서 위로 한 번씩 훑어 이웃 줄보다 WIDEN_SLOPE 넘게 작지 않게 한다.
  const fall = WIDEN_SLOPE * step;
  for (let i = 1; i < spread.length; i += 1) {
    spread[i] = Math.max(spread[i] ?? 0, (spread[i - 1] ?? 0) - fall);
  }
  for (let i = spread.length - 2; i >= 0; i -= 1) {
    spread[i] = Math.max(spread[i] ?? 0, (spread[i + 1] ?? 0) - fall);
  }
  return spread.map((_, i) => {
    const values = near(spread, i);
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  });
}

const NO_GROW: LegEdges = [0, 0, 0, 0];

/**
 * 그림의 가로 자리 u(그림 폭 비율)가 그 높이에서 늘어나며 밀리는 거리(상자 폭 비율).
 * 다리 안쪽은 두 끝 사이를 고르게 늘리고, 다리 밖은 가까운 끝과 같이 민다.
 */
export function legWidenAt(
  widen: readonly LegWiden[],
  side: "left" | "right",
  u: number,
  row: number,
): number {
  const next = widen.findIndex((item) => item.row >= row);
  const below = widen[next < 0 ? widen.length - 1 : next];
  const above = widen[next <= 0 ? (next < 0 ? widen.length - 1 : 0) : next - 1];
  if (!above || !below) return 0;
  const gap = below.row - above.row;
  const t = gap > 0 ? (row - above.row) / gap : 0;
  const [a, b] = side === "left" ? ([0, 1] as const) : ([2, 3] as const);
  const mix = (from: LegEdges, to: LegEdges, k: 0 | 1 | 2 | 3) => from[k] + (to[k] - from[k]) * t;
  const start = mix(above.edges, below.edges, a);
  const end = mix(above.edges, below.edges, b);
  const q = end > start ? Math.min(1, Math.max(0, (u - start) / (end - start))) : 0.5;
  const outward = mix(above.grow, below.grow, a);
  return -outward + (outward + mix(above.grow, below.grow, b)) * q;
}

/**
 * 무릎 줄에서 위로 올라가며 가르는 자리(split)의 틈이 끊기는 곳. 그 줄의 위 끝(그림 높이 비율)이다.
 * 다리 안의 레이스 무늬 구멍과 얇은 봉제선은 틈으로 세지 않는다.
 */
function crotchRow(grid: AlphaGrid, knee: number, split: number): number {
  let y = Math.min(grid.height - 1, Math.round(knee * (grid.height - 1)));
  while (y > 0) {
    const edges = garmentEdges(grid, (y - 1) / (grid.height - 1), split);
    if (!edges || edges[2] - edges[1] < MIN_GAP) break;
    y -= 1;
  }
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
