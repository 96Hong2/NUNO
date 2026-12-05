import type { TwinLandmarks } from "@nuno/twin";
import type { TwinFrame } from "./twin-figure-frame";

/** 무대 확대 배율의 범위 */
export const STAGE_ZOOM = { min: 1, max: 4 } as const;

/** 「확대」, 「축소」 단추 한 번에 바뀌는 배율 */
const ZOOM_STEP = 1.5;

/** 얼굴을 맞출 때 얼굴이 무대 폭에서 차지하는 몫 */
const FACE_SHARE = 0.5;

/** 얼굴을 맞출 때 얼굴 가운데를 둘 높이(무대 높이 대비). 아래 「처음과 비교」 단추를 피해 조금 위다 */
const FACE_LINE = 0.42;

export interface StageView {
  zoom: number;
  pan: { x: number; y: number };
}

export const WHOLE_BODY: StageView = { zoom: 1, pan: { x: 0, y: 0 } };

const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** 무대 안 사각. 단위는 화면 점(pt)이다 */
export interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 옮김 한계를 잴 때 쓰는 무대 크기와 트윈 몸이 놓인 사각 */
export interface StageBounds {
  boxWidth: number;
  boxHeight: number;
  subject: StageRect;
}

/**
 * 트윈 몸이 놓인 사각. 얼굴 점과 몸 점(사진 대비 0~1)을 감싸 사진 바탕은 뺀다.
 * 점이 없으면 사진 사각 전체다.
 */
export function twinStageBounds(frame: TwinFrame, landmarks: TwinLandmarks): StageBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of [...landmarks.face, ...landmarks.pose]) {
    const [x, y] = point;
    if (typeof x !== "number" || typeof y !== "number") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, within(x, 0, 1));
    maxX = Math.max(maxX, within(x, 0, 1));
    minY = Math.min(minY, within(y, 0, 1));
    maxY = Math.max(maxY, within(y, 0, 1));
  }
  const subject =
    maxX > minX && maxY > minY
      ? {
          left: frame.left + minX * frame.width,
          top: frame.top + minY * frame.height,
          width: (maxX - minX) * frame.width,
          height: (maxY - minY) * frame.height,
        }
      : { left: frame.left, top: frame.top, width: frame.width, height: frame.height };
  return { boxWidth: frame.boxWidth, boxHeight: frame.boxHeight, subject };
}

/**
 * 옮김 값을 묶는다. 무대 가운데가 늘 트윈 몸 사각 안에 있어 트윈이 무대 밖으로 다 나가지 않고,
 * 확대한 그림 상자가 무대를 덮어 빈 바탕이 드러나지 않는다. 배율은 무대 가운데를 기준으로 커진다.
 */
export function clampStagePan(
  pan: { x: number; y: number },
  zoom: number,
  bounds: StageBounds,
): { x: number; y: number } {
  if (zoom <= STAGE_ZOOM.min) return { x: 0, y: 0 };
  const axis = (value: number, box: number, start: number, size: number) => {
    const middle = box / 2;
    const near = middle + (start - middle) * zoom;
    const far = middle + (start + size - middle) * zoom;
    const cover = (zoom - 1) * middle;
    const low = Math.max(middle - far, -cover);
    const high = Math.min(middle - near, cover);
    return low <= high ? within(value, low, high) : within(value, -cover, cover);
  };
  const { subject } = bounds;
  return {
    x: axis(pan.x, bounds.boxWidth, subject.left, subject.width),
    y: axis(pan.y, bounds.boxHeight, subject.top, subject.height),
  };
}

/** 무대 가운데를 붙든 채 배율을 바꾼다 */
export function zoomStageTo(view: StageView, zoom: number, bounds: StageBounds): StageView {
  const next = within(zoom, STAGE_ZOOM.min, STAGE_ZOOM.max);
  const ratio = next / view.zoom;
  return {
    zoom: next,
    pan: clampStagePan({ x: view.pan.x * ratio, y: view.pan.y * ratio }, next, bounds),
  };
}

/** 「확대」 는 한 단계 키우고, 「축소」 는 한 단계 줄인다. 끝 단계 가까이면 끝 배율로 맞춘다 */
export function stepStageZoom(view: StageView, direction: 1 | -1, bounds: StageBounds): StageView {
  const raw = direction > 0 ? view.zoom * ZOOM_STEP : view.zoom / ZOOM_STEP;
  const snapped = direction < 0 && raw < 1.2 ? STAGE_ZOOM.min : raw;
  return zoomStageTo(view, snapped, bounds);
}

/**
 * 얼굴 점(사진 대비 0~1)을 감싼 사각이 무대 폭의 절반쯤 되게 키우고 얼굴을 무대 가운데 조금 위로 옮긴다.
 * 얼굴 점이 없으면 전신으로 둔다.
 */
export function faceStageView(
  frame: TwinFrame,
  landmarks: TwinLandmarks,
  bounds: StageBounds,
): StageView {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of landmarks.face) {
    const [x, y] = point;
    if (typeof x !== "number" || typeof y !== "number") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!(maxX > minX && maxY > minY && frame.width > 0)) return WHOLE_BODY;
  const faceWidth = (maxX - minX) * frame.width;
  const faceHeight = (maxY - minY) * frame.height;
  const zoom = within(
    Math.min(
      (frame.boxWidth * FACE_SHARE) / faceWidth,
      (frame.boxHeight * FACE_SHARE) / faceHeight,
    ),
    STAGE_ZOOM.min,
    STAGE_ZOOM.max,
  );
  const faceX = frame.left + ((minX + maxX) / 2) * frame.width;
  const faceY = frame.top + ((minY + maxY) / 2) * frame.height;
  const middleX = frame.boxWidth / 2;
  const middleY = frame.boxHeight / 2;
  const pan = {
    x: -(faceX - middleX) * zoom,
    y: frame.boxHeight * FACE_LINE - middleY - (faceY - middleY) * zoom,
  };
  return { zoom, pan: clampStagePan(pan, zoom, bounds) };
}

/**
 * 키나 「위아래」 가 바뀌어 그림 자리가 달라져도, 무대 가운데에 있던 사진 속 자리를 그대로 무대 가운데에 둔다.
 * 배율은 그대로 두고 옮김만 새 그림 자리에 맞춰 다시 묶는다.
 */
export function followStageFrame(
  view: StageView,
  previous: TwinFrame,
  next: TwinFrame,
  bounds: StageBounds,
): StageView {
  if (view.zoom <= STAGE_ZOOM.min || previous.width <= 0 || previous.height <= 0) {
    return { zoom: view.zoom, pan: clampStagePan(view.pan, view.zoom, bounds) };
  }
  const axis = (
    pan: number,
    box: number,
    start: number,
    size: number,
    nextStart: number,
    nextSize: number,
  ) => {
    const middle = box / 2;
    const share = (middle - pan / view.zoom - start) / size;
    return (middle - (nextStart + share * nextSize)) * view.zoom;
  };
  const pan = {
    x: axis(view.pan.x, next.boxWidth, previous.left, previous.width, next.left, next.width),
    y: axis(view.pan.y, next.boxHeight, previous.top, previous.height, next.top, next.height),
  };
  return { zoom: view.zoom, pan: clampStagePan(pan, view.zoom, bounds) };
}
