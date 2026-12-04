import type { TwinLandmarks } from "./twin-warp";

/** 원 안에 놓을 사진의 자리와 크기(원 왼쪽 위 기준 픽셀) */
export interface FaceCrop {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** head 는 머리와 어깨선까지 보이는 얼굴 원, face 는 눈과 입이 크게 보이는 메이크업 썸네일이다 */
export type FaceCropZoom = "head" | "face";

// 얼굴 폭이 원 지름에서 차지할 몫과, 눈 가운데를 놓을 높이(원 지름 대비).
// 머리 장식은 계산에 넣지 않아서 리본이 큰 트윈도 얼굴 크기가 같다.
const ZOOM: Record<FaceCropZoom, { faceShare: number; eyeLine: number }> = {
  head: { faceShare: 0.46, eyeLine: 0.45 },
  face: { faceShare: 0.86, eyeLine: 0.4 },
};

// 얼굴 점(MediaPipe 478점)의 두 눈 바깥과 안쪽 꼬리
const EYE_POINTS = [33, 133, 362, 263] as const;

/**
 * 트윈 사진을 얼굴 점 기준으로 원 안에 자른다. 얼굴 폭과 눈 높이가 어느 트윈이든 같게 나온다.
 * 사진은 landmarks `image` 와 같은 비율로 그린다고 본다. 얼굴 점이 모자라면 null.
 */
export function twinFaceCrop(
  landmarks: TwinLandmarks,
  size: number,
  zoom: FaceCropZoom = "head",
): FaceCrop | null {
  const { width: imageWidth, height: imageHeight } = landmarks.image;
  if (!(imageWidth > 0 && imageHeight > 0 && size > 0)) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  for (const point of landmarks.face) {
    const x = point[0];
    if (typeof x !== "number" || !Number.isFinite(x)) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  if (!(maxX > minX)) return null;

  let eyeX = 0;
  let eyeY = 0;
  for (const index of EYE_POINTS) {
    const x = landmarks.face[index]?.[0];
    const y = landmarks.face[index]?.[1];
    if (typeof x !== "number" || typeof y !== "number") return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    eyeX += x / EYE_POINTS.length;
    eyeY += y / EYE_POINTS.length;
  }

  const { faceShare, eyeLine } = ZOOM[zoom];
  const width = (size * faceShare) / (maxX - minX);
  const height = width * (imageHeight / imageWidth);
  return {
    left: size / 2 - eyeX * width,
    top: size * eyeLine - eyeY * height,
    width,
    height,
  };
}
