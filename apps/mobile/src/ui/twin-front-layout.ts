import { legLengthGrowth, TWIN_PARAM_RANGES } from "@nuno/twin";

/** 꾸민 트윈 정면 사진의 폭. 프리셋 기본 사진(base.jpg) 폭과 같다. */
export const TWIN_FRONT_WIDTH = 900;

/** 정면 사진 JPEG 품질 */
export const TWIN_FRONT_JPEG_QUALITY = 90;

/**
 * 사진 위쪽 여백(사진 높이 대비). 「위아래」 를 끝값(108%)까지, 「다리 길이」 를 끝값까지 늘리면 발목 기준으로 위로 자라므로
 * 그만큼 위를 비워 머리카락이 잘리지 않게 한다.
 */
export const TWIN_FRONT_TOP_PAD =
  (TWIN_PARAM_RANGES.stretchY.max / 100) * legLengthGrowth(TWIN_PARAM_RANGES.legLength.max) - 1;

export interface TwinFrontLayout {
  /** 캔버스 폭과 높이(px) */
  width: number;
  height: number;
  /** 그물의 0~1 좌표를 펼칠 사진 자리 */
  rect: { left: number; top: number; width: number; height: number };
}

/**
 * 정면 사진 캔버스. 그림 좌표는 무대와 같은 landmarks `image` 크기를 기준으로 하고,
 * 폭을 TWIN_FRONT_WIDTH 로 맞춘 배율로 그린다. 무대 상자 크기와 키 배율은 쓰지 않는다.
 * topPad 는 사진 위쪽 여백이다. 0 이면 프리셋 기본 사진(base.jpg)과 같은 틀이다.
 */
export function twinFrontLayout(
  image: { width: number; height: number },
  topPad = TWIN_FRONT_TOP_PAD,
): TwinFrontLayout {
  const scale = TWIN_FRONT_WIDTH / image.width;
  const height = image.height * scale;
  const top = height * topPad;
  return {
    width: TWIN_FRONT_WIDTH,
    height: Math.round(top + height),
    rect: { left: 0, top, width: TWIN_FRONT_WIDTH, height },
  };
}
