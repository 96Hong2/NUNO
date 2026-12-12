import { DEFAULT_TWIN_PARAMS, stageHeightScale, type TwinParams } from "@nuno/twin";

/** 트윈 그림 상자 안에서 사진을 그릴 자리. 단위는 화면 점(pt)이다. */
export interface TwinFrame {
  boxWidth: number;
  boxHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

// 처음 키(162cm)에 「위아래」 를 108% 까지 늘려도 머리가 상자 위로 잘리지 않게 사진을 상자 높이보다 조금 작게 그린다.
const HEIGHT_SHARE = 0.92;

/**
 * 사진을 상자 가로 가운데, 아래 끝에 맞춰 비율 그대로 넣는다. 늘려 맞추기는 발목을 기준으로 위로 자란다.
 * 처음 키는 키 칸이 생기기 전과 같은 크기이고, 다른 키는 `stageHeightScale` 만큼 발 끝을 기준으로 위아래로 바뀐다.
 * 같은 키면 「트윈」 칸, 체형 편집, 「코디」 무대의 꾸민 트윈이 상자 대비 같은 크기다.
 */
export function twinFrame(
  boxWidth: number,
  boxHeight: number,
  image: { width: number; height: number },
  params: Pick<TwinParams, "heightCm" | "stretchY" | "legLength"> = DEFAULT_TWIN_PARAMS,
): TwinFrame {
  const fit = Math.min(boxWidth / image.width, (boxHeight * HEIGHT_SHARE) / image.height);
  // 키가 커져도 상자 가로를 넘지 않는다.
  const scale = Math.min(fit * stageHeightScale(params.heightCm, params.stretchY, params.legLength), boxWidth / image.width);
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
