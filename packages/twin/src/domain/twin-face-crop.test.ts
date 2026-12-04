import { describe, expect, it } from "vitest";
import { twinFaceCrop } from "./twin-face-crop";
import type { TwinLandmarks } from "./twin-warp";

/**
 * 얼굴 점 478개를 가진 가짜 점. 얼굴 둘레는 가운데 (cx, cy), 가로 반지름 rx 의 타원이고
 * 눈꼬리 넷(33, 133, 362, 263)은 cy 보다 0.01 위에 둔다.
 */
function landmarks(cx: number, cy: number, rx: number, image = { width: 1000, height: 1300 }) {
  const face = Array.from({ length: 478 }, (_, index) => {
    const angle = (index / 478) * Math.PI * 2;
    return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * rx * 1.2, 0];
  });
  face[33] = [cx - rx * 0.7, cy - 0.01, 0];
  face[133] = [cx - rx * 0.2, cy - 0.01, 0];
  face[362] = [cx + rx * 0.2, cy - 0.01, 0];
  face[263] = [cx + rx * 0.7, cy - 0.01, 0];
  return { image, face, pose: [] } satisfies TwinLandmarks;
}

/** 자른 결과에서 원 안의 얼굴 폭과 눈 가운데 자리를 다시 구한다 */
function placed(marks: TwinLandmarks, size: number) {
  const crop = twinFaceCrop(marks, size);
  if (!crop) throw new Error("crop 이 없다");
  const xs = marks.face.map((p) => p[0] ?? 0);
  const eye = [33, 133, 362, 263].map((i) => marks.face[i] ?? []);
  const eyeX = eye.reduce((sum, p) => sum + (p[0] ?? 0), 0) / 4;
  const eyeY = eye.reduce((sum, p) => sum + (p[1] ?? 0), 0) / 4;
  return {
    faceWidth: (Math.max(...xs) - Math.min(...xs)) * crop.width,
    eyeX: crop.left + eyeX * crop.width,
    eyeY: crop.top + eyeY * crop.height,
    crop,
  };
}

describe("트윈 얼굴 원 자르기", () => {
  it("얼굴이 작은 사진과 큰 사진도 원 안에서 얼굴 폭과 눈 자리가 같다", () => {
    const small = placed(landmarks(0.49, 0.13, 0.05), 64);
    const large = placed(landmarks(0.5, 0.19, 0.078), 64);
    expect(small.faceWidth).toBeCloseTo(large.faceWidth, 6);
    expect(small.eyeX).toBeCloseTo(large.eyeX, 6);
    expect(small.eyeY).toBeCloseTo(large.eyeY, 6);
  });

  it("눈 가운데가 원 가로 가운데에 온다", () => {
    const { eyeX } = placed(landmarks(0.42, 0.15, 0.06), 80);
    expect(eyeX).toBeCloseTo(40, 6);
  });

  it("원 지름이 두 배면 얼굴 폭과 눈 높이도 두 배다", () => {
    const one = placed(landmarks(0.5, 0.15, 0.06), 50);
    const two = placed(landmarks(0.5, 0.15, 0.06), 100);
    expect(two.faceWidth).toBeCloseTo(one.faceWidth * 2, 6);
    expect(two.eyeY).toBeCloseTo(one.eyeY * 2, 6);
  });

  it("사진 비율을 지켜 높이를 정한다", () => {
    const { crop } = placed(landmarks(0.5, 0.15, 0.06, { width: 900, height: 1205 }), 64);
    expect(crop.height / crop.width).toBeCloseTo(1205 / 900, 6);
  });

  it("메이크업 썸네일 확대는 얼굴 원보다 얼굴이 크다", () => {
    const marks = landmarks(0.5, 0.15, 0.06);
    const head = twinFaceCrop(marks, 64, "head");
    const face = twinFaceCrop(marks, 64, "face");
    expect(face && head && face.width > head.width).toBe(true);
  });

  it("눈꼬리 점이 없으면 null 이다", () => {
    expect(
      twinFaceCrop({ image: { width: 1, height: 1 }, face: [[0.4], [0.6]], pose: [] }, 64),
    ).toBe(null);
  });
});
