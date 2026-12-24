/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_TWIN_PARAMS,
  pointsOnMesh,
  warpMesh,
  type TwinLandmarks,
  type TwinPoint,
} from "@nuno/twin";
import { legBands, type LegFit } from "@nuno/wardrobe";
import { describe, expect, it } from "vitest";
import { garmentMesh } from "./garment-mesh";
import { TWIN_MESH_GRID } from "./twin-figure-frame";

const HARIN = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../assets/twins/harin/landmarks.json",
);
const landmarks = JSON.parse(readFileSync(HARIN, "utf8")) as TwinLandmarks;

// 하린 무대의 레깅스와 비슷한 상자와 다리 맞춤 값
const BOX = { x: 0.41, y: 0.47, width: 0.18, height: 0.43 };
const LEGS: LegFit = { split: 0.48, left: -0.03, right: 0.05, crotch: 0.18, knee: 0.52 };

/** 띠 그리기가 그 절반의 그림 자리(u, v)를 놓는 사진 자리: 상자 왼쪽 + (u + 그 높이 옮김 거리) × 상자 폭 */
function bandPlace(side: "left" | "right", u: number, v: number): TwinPoint {
  const band = legBands(LEGS).find((b) => v >= b.top && v <= b.bottom)!;
  const t = (v - band.top) / (band.bottom - band.top);
  const shift = band[side].from + (band[side].to - band[side].from) * t;
  return { x: BOX.x + (u + shift) * BOX.width, y: BOX.y + v * BOX.height };
}

describe("garmentMesh 다리 맞춤 옷 그물", () => {
  const plain = (points: readonly TwinPoint[]) =>
    pointsOnMesh(warpMesh(landmarks, DEFAULT_TWIN_PARAMS, TWIN_MESH_GRID), points);

  it("처음 값 트윈에서 꼭짓점의 사진 자리는 띠 그리기 자리와 같다", () => {
    const mesh = garmentMesh(BOX, LEGS, plain);
    // 왼쪽 절반 꼭짓점이 먼저, 오른쪽 절반이 뒤에 같은 수만큼 온다
    const half = mesh.textures.length / 2;
    const worst = Math.max(
      ...mesh.textures.map((texture, i) => {
        const want = bandPlace(i < half ? "left" : "right", texture.x, texture.y);
        const got = mesh.positions[i]!;
        return Math.max(Math.abs(got.x - want.x), Math.abs(got.y - want.y));
      }),
    );
    expect(worst).toBeLessThan(1e-9);
  });

  it("띠 경계 줄(가랑이, 무릎)을 꼭짓점 줄로 갖고, 그림 자리는 0~1 을 덮는다", () => {
    const mesh = garmentMesh(BOX, LEGS, (points) => [...points]);
    const ys = new Set(mesh.textures.map((point) => point.y));
    expect(ys.has(LEGS.crotch)).toBe(true);
    expect(ys.has(LEGS.knee)).toBe(true);
    expect(Math.min(...mesh.textures.map((p) => p.x))).toBe(0);
    expect(Math.max(...mesh.textures.map((p) => p.x))).toBe(1);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(1);
  });

  it("무릎 아래에서 두 절반은 각자의 옮김 거리만큼 떨어지고, 감싼 상자는 꼭짓점을 모두 덮는다", () => {
    const mesh = garmentMesh(BOX, LEGS, (points) => [...points]);
    const atSplit = mesh.textures
      .map((texture, i) => ({ texture, point: mesh.positions[i]! }))
      .filter(({ texture }) => texture.x === LEGS.split && texture.y === 1);
    expect(atSplit).toHaveLength(2);
    const gap = Math.abs(atSplit[0]!.point.x - atSplit[1]!.point.x);
    expect(gap).toBeCloseTo((LEGS.right - LEGS.left) * BOX.width, 12);
    for (const point of mesh.positions) {
      expect(point.x).toBeGreaterThanOrEqual(mesh.bounds.x);
      expect(point.x).toBeLessThanOrEqual(mesh.bounds.x + mesh.bounds.width + 1e-12);
      expect(point.y).toBeGreaterThanOrEqual(mesh.bounds.y);
      expect(point.y).toBeLessThanOrEqual(mesh.bounds.y + mesh.bounds.height + 1e-12);
    }
  });

  it("다리 폭을 늘리는 값이 있으면 네 끝이 그만큼 밖으로 나가고, 감싼 상자가 늘어난 자리를 담는다", () => {
    const edges = [0.1, 0.4, 0.6, 0.9] as const;
    const grow = [0.2, 0.05, 0.05, 0.2] as const;
    const legs: LegFit = {
      split: 0.5,
      left: 0,
      right: 0,
      crotch: 0,
      knee: 0.5,
      widen: [
        { row: 0, edges, grow },
        { row: 1, edges, grow },
      ],
    };
    const mesh = garmentMesh({ x: 0, y: 0, width: 1, height: 1 }, legs);
    // 그림 왼쪽 끝은 바깥 끝과 같이 0.2 밀리고, 가르는 자리는 안쪽 끝과 같이 0.05 밀린다.
    const xs = (u: number) =>
      mesh.positions.filter((_, i) => mesh.textures[i]?.x === u).map((point) => point.x);
    expect(Math.min(...xs(0))).toBeCloseTo(-0.2, 9);
    expect(Math.max(...xs(1))).toBeCloseTo(1.2, 9);
    expect(Math.min(...xs(0.5))).toBeCloseTo(0.45, 9);
    expect(Math.max(...xs(0.5))).toBeCloseTo(0.55, 9);
    expect(mesh.bounds.x).toBeCloseTo(-0.2, 9);
    expect(mesh.bounds.width).toBeCloseTo(1.4, 9);
  });
});
