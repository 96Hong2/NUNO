import { describe, expect, it } from "vitest";
import { facePhotoPoint, makeupClipPolygon, moveMakeupRect } from "./twin-makeup";
import type { TwinLandmarks } from "./twin-warp";

const PHOTO = { width: 900, height: 1205 };

/** 얼굴 점 478개를 가진 가짜 점. 점마다 둥근 얼굴 둘레 위에 고르게 놓는다 */
function landmarks(shift = { x: 0, y: 0 }, scale = 1): TwinLandmarks {
  const face = Array.from({ length: 478 }, (_, index) => {
    const angle = (index / 478) * Math.PI * 2;
    return [
      0.5 + shift.x + Math.cos(angle) * 0.06 * scale,
      0.15 + shift.y + Math.sin(angle) * 0.07 * scale,
      0,
    ];
  });
  return { image: { width: 1000, height: 1300 }, face, pose: [] };
}

const RECT = { x: 0.44, y: 0.1, width: 0.12, height: 0.08 };

describe("메이크업 사각 옮기기", () => {
  it("얼굴 점이 같으면 사각이 그대로다", () => {
    const moved = moveMakeupRect(RECT, landmarks(), landmarks(), PHOTO);
    expect(moved.x).toBeCloseTo(RECT.x, 10);
    expect(moved.y).toBeCloseTo(RECT.y, 10);
    expect(moved.width).toBeCloseTo(RECT.width, 10);
    expect(moved.height).toBeCloseTo(RECT.height, 10);
  });

  it("헤어 칸 사진의 얼굴이 아래로 10px 옮겨 가면 사각도 10px 내려간다", () => {
    const to = landmarks({ x: 0, y: 10 / PHOTO.height });
    const moved = moveMakeupRect(RECT, landmarks(), to, PHOTO);
    expect((moved.y - RECT.y) * PHOTO.height).toBeCloseTo(10, 6);
    expect(moved.x).toBeCloseTo(RECT.x, 10);
    expect(moved.height).toBeCloseTo(RECT.height, 10);
  });

  it("얼굴이 커지면 사각도 같은 배율로 커진다", () => {
    const moved = moveMakeupRect(RECT, landmarks(), landmarks({ x: 0, y: 0 }, 1.1), PHOTO);
    expect(moved.width / RECT.width).toBeCloseTo(1.1, 6);
    expect(moved.height / RECT.height).toBeCloseTo(1.1, 6);
  });
});

describe("메이크업을 그릴 얼굴 안쪽 영역", () => {
  it("점은 사진 전체 대비 비율이라 사진 크기를 곱한 픽셀 좌표로 바뀐다", () => {
    const point = facePhotoPoint(
      { image: { width: 1000, height: 1300 }, face: [[0.2, 0.1]], pose: [] },
      PHOTO,
      0,
    );
    expect(point.x).toBeCloseTo(180, 10);
    expect(point.y).toBeCloseTo(120.5, 10);
  });

  it("영역의 모든 점은 눈썹 아랫줄 높이 이상 아래이고, 코끝 둘레로 한 바퀴 돈다", () => {
    const marks = landmarks();
    const polygon = makeupClipPolygon(marks, PHOTO);
    const browTop = Math.min(
      ...[46, 53, 52, 65, 55, 285, 295, 282, 283, 276].map(
        (i) => facePhotoPoint(marks, PHOTO, i).y,
      ),
    );
    expect(polygon.length).toBeGreaterThan(10);
    for (const point of polygon) expect(point.y).toBeGreaterThanOrEqual(browTop - 1e-6);
    const nose = facePhotoPoint(marks, PHOTO, 1);
    const angles = polygon.map((point) => Math.atan2(point.y - nose.y, point.x - nose.x));
    expect([...angles].sort((a, b) => a - b)).toEqual(angles);
  });
});

describe("눈썹 줄 여백", () => {
  it("여백을 주면 눈썹 줄 점이 그만큼 아래로 내려간다", () => {
    const marks = landmarks();
    const plain = makeupClipPolygon(marks, PHOTO);
    const lowered = makeupClipPolygon(marks, PHOTO, 8);
    expect(Math.min(...lowered.map((p) => p.y))).toBeCloseTo(Math.min(...plain.map((p) => p.y)) + 8, 6);
  });
});
