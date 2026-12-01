import { DEFAULT_TWIN_PARAMS, stageHeightScale } from "@nuno/twin";

/** 트윈 그림 상자 안에서 사진을 그릴 자리. 단위는 화면 점(pt)이다. */
export interface TwinFrame {
  boxWidth: number;
  boxHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

// 가장 큰 키에 「위아래」 를 108% 까지 늘려도 머리가 상자 위로 잘리지 않게 사진을 상자 높이보다 조금 작게 그린다.
const HEIGHT_SHARE = 0.92;

/**
 * 사진을 상자 가로 가운데, 아래 끝에 맞춰 비율 그대로 넣는다. 늘려 맞추기는 발목을 기준으로 위로 자란다.
 * 키가 작을수록 작게 그린다. 같은 키면 「트윈」 칸, 체형 편집, 「코디」 무대에서 상자 대비 크기가 같다.
 */
export function twinFrame(
  boxWidth: number,
  boxHeight: number,
  image: { width: number; height: number },
  heightCm: number = DEFAULT_TWIN_PARAMS.heightCm,
): TwinFrame {
  const fit = Math.min(boxWidth / image.width, (boxHeight * HEIGHT_SHARE) / image.height);
  const scale = fit * stageHeightScale(heightCm);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    boxWidth,
    boxHeight,
    left: (boxWidth - width) / 2,
    top: boxHeight - height,
    width,
    height,
  };
}
