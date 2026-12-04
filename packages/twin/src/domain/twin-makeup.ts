import type { TwinLandmarks } from "./twin-warp";

/** 덧그림 사각. 트윈 기본 사진 크기 대비 0~1 이고 원점은 왼쪽 위다 */
export interface MakeupRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 사진 픽셀 좌표의 점 */
export interface PhotoPoint {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

/**
 * 얼굴 점 하나를 사진 픽셀 좌표로 바꾼다. 점은 landmarks `image` 크기 기준 0~1 이고,
 * 사진은 그 크기 가운데에 원래 크기로 놓인다(트윈 그림이 fit="none" 으로 펼치는 자리와 같다).
 */
export function facePhotoPoint(landmarks: TwinLandmarks, photo: Size, index: number): PhotoPoint {
  const point = landmarks.face[index] ?? [];
  const { width, height } = landmarks.image;
  return {
    x: (point[0] ?? 0) * width - (width - photo.width) / 2,
    y: (point[1] ?? 0) * height - (height - photo.height) / 2,
  };
}

function faceBox(landmarks: TwinLandmarks, photo: Size) {
  const points = landmarks.face.map((_, index) => facePhotoPoint(landmarks, photo, index));
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/**
 * 트윈 기본 사진에 맞춘 덧그림 사각을 다른 헤어 칸 사진의 얼굴 자리로 옮긴다.
 * 두 사진의 얼굴 점 상자를 견줘 가운데를 옮기고 가로세로 배율을 맞춘다. 두 점이 같으면 사각도 같다.
 */
export function moveMakeupRect(
  rect: MakeupRect,
  from: TwinLandmarks,
  to: TwinLandmarks,
  photo: Size,
): MakeupRect {
  const a = faceBox(from, photo);
  const b = faceBox(to, photo);
  const scaleX = a.width > 0 ? b.width / a.width : 1;
  const scaleY = a.height > 0 ? b.height / a.height : 1;
  const left = b.left + (rect.x * photo.width - a.left) * scaleX;
  const top = b.top + (rect.y * photo.height - a.top) * scaleY;
  return {
    x: left / photo.width,
    y: top / photo.height,
    width: (rect.width * photo.width * scaleX) / photo.width,
    height: (rect.height * photo.height * scaleY) / photo.height,
  };
}

// MediaPipe Face Mesh 의 얼굴 윤곽 점과 두 눈썹 아랫줄 점 번호
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
] as const;
const BROW_LOWER = [46, 53, 52, 65, 55, 285, 295, 282, 283, 276] as const;
const NOSE_TIP = 1;

/**
 * 메이크업을 그려도 되는 얼굴 안쪽 영역. 얼굴 윤곽 안이면서 눈썹 아랫줄보다 아래다.
 * 앞머리는 눈썹 위나 얼굴 윤곽 밖에 있으므로, 이 영역으로 덧그림을 자르면 앞머리를 덮지 않는다.
 * browMargin 만큼 눈썹 줄을 아래로 내려, 가장자리를 흐려 그려도 눈썹 줄 위로 번지지 않게 한다.
 * 사진 픽셀 좌표의 다각형을 코끝 둘레 각도 순으로 돌려준다.
 */
export function makeupClipPolygon(
  landmarks: TwinLandmarks,
  photo: Size,
  browMargin = 0,
): PhotoPoint[] {
  const at = (index: number) => facePhotoPoint(landmarks, photo, index);
  const brow = BROW_LOWER.map(at)
    .map((point) => ({ x: point.x, y: point.y + browMargin }))
    .sort((a, b) => a.x - b.x);
  const browAt = (x: number) => {
    const first = brow[0];
    const last = brow[brow.length - 1];
    if (!first || !last) return 0;
    if (x <= first.x) return first.y;
    if (x >= last.x) return last.y;
    for (let i = 1; i < brow.length; i += 1) {
      const a = brow[i - 1];
      const b = brow[i];
      if (a && b && x <= b.x) return a.y + ((b.y - a.y) * (x - a.x)) / Math.max(b.x - a.x, 1e-6);
    }
    return last.y;
  };
  const below = FACE_OVAL.map(at).filter((point) => point.y > browAt(point.x));
  const center = at(NOSE_TIP);
  const angle = (point: PhotoPoint) => Math.atan2(point.y - center.y, point.x - center.x);
  return [...brow, ...below].sort((a, b) => angle(a) - angle(b));
}
