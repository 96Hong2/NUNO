import type { TwinPoint } from "@nuno/twin";
import { legBands, type LegBand, type LegFit } from "@nuno/wardrobe";

type Box = { x: number; y: number; width: number; height: number };

/** 두 다리를 맞춘 옷 그림을 트윈 그물에 얹어 그릴 그물 */
export interface GarmentMesh {
  /** 그릴 자리(사진 대비 0~1) */
  positions: TwinPoint[];
  /** 옷 그림에서 가져올 자리(그림 대비 0~1) */
  textures: TwinPoint[];
  /** 삼각형 세 꼭짓점 번호 */
  indices: number[];
  /** positions 를 모두 감싼 상자(사진 대비 0~1). 「옷 조정」 크기와 옮기기는 이 상자에 건다 */
  bounds: Box;
}

/** 절반 하나를 가로로 나누는 칸 수. 트윈 그물 한 칸보다 촘촘해 칸 안 직선 보간 차이가 1px 안팎이다 */
const HALF_COLS = 12;
/** 옷 그림 높이를 세로로 나누는 칸 수. 띠 경계는 따로 긋는다 */
const ROWS = 64;

/** 띠 경계를 지나는 세로 줄(그림 높이 비율). 띠마다 높이에 비례해 나눈다 */
function rowLines(bands: readonly LegBand[]): number[] {
  const lines = [0];
  for (const band of bands) {
    const steps = Math.max(1, Math.ceil((band.bottom - band.top) * ROWS));
    for (let i = 1; i <= steps; i += 1) {
      // 띠 끝 줄은 경계 값 그대로 넣어, 옮김 거리를 고르는 띠가 줄마다 어긋나지 않게 한다.
      lines.push(i === steps ? band.bottom : band.top + ((band.bottom - band.top) * i) / steps);
    }
  }
  return lines;
}

/** 그 높이에서 절반을 옮기는 거리(상자 폭 비율). 띠 위 끝 from 에서 아래 끝 to 로 고르게 바뀐다 */
function shiftAt(bands: readonly LegBand[], side: "left" | "right", v: number): number {
  const band = bands.find((b) => v <= b.bottom) ?? bands[bands.length - 1];
  if (!band) return 0;
  const shift = band[side];
  const t = band.bottom > band.top ? (v - band.top) / (band.bottom - band.top) : 0;
  return shift.from + (shift.to - shift.from) * Math.min(1, Math.max(0, t));
}

/**
 * 다리를 맞춘 옷 그림을 두 절반 그물로 나눈다. 꼭짓점의 사진 자리는 띠 그리기(GarmentPicture)와 같은
 * 「상자 왼쪽 + (그림 가로 비율 + 그 높이 옮김 거리) × 상자 폭」 이고, 그 점을 warp 로 트윈 그물과 같이 옮긴다.
 * 두 절반은 가르는 자리에서 꼭짓점을 따로 두어 옮기는 거리가 달라도 서로 끌려가지 않는다.
 */
export function garmentMesh(
  box: Box,
  legs: LegFit,
  warp: (points: readonly TwinPoint[]) => TwinPoint[],
): GarmentMesh {
  const bands = legBands(legs);
  const rows = rowLines(bands);
  const split = Math.min(1, Math.max(0, legs.split));
  const textures: TwinPoint[] = [];
  const placed: TwinPoint[] = [];
  const indices: number[] = [];
  for (const [side, u0, u1] of [
    ["left", 0, split],
    ["right", split, 1],
  ] as const) {
    if (u1 <= u0) continue;
    const first = textures.length;
    for (const v of rows) {
      const shift = shiftAt(bands, side, v);
      for (let c = 0; c <= HALF_COLS; c += 1) {
        const u = u0 + ((u1 - u0) * c) / HALF_COLS;
        textures.push({ x: u, y: v });
        placed.push({ x: box.x + (u + shift) * box.width, y: box.y + v * box.height });
      }
    }
    const stride = HALF_COLS + 1;
    for (let r = 0; r + 1 < rows.length; r += 1) {
      for (let c = 0; c < HALF_COLS; c += 1) {
        const topLeft = first + r * stride + c;
        const bottomLeft = topLeft + stride;
        indices.push(topLeft, topLeft + 1, bottomLeft + 1, topLeft, bottomLeft + 1, bottomLeft);
      }
    }
  }
  const positions = warp(placed);
  const xs = positions.map((point) => point.x);
  const ys = positions.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    positions,
    textures,
    indices,
    bounds: { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top },
  };
}
