/** 트윈 그림 상자 안에서 사진을 그릴 자리. 단위는 화면 점(pt)이다. */
export interface TwinFrame {
  boxWidth: number;
  boxHeight: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

// 「위아래」 를 108% 까지 늘려도 머리가 상자 위로 잘리지 않게 사진을 상자 높이보다 조금 작게 그린다.
const HEIGHT_SHARE = 0.92;

/** 사진을 상자 가로 가운데, 아래 끝에 맞춰 비율 그대로 넣는다. 늘려 맞추기는 발목을 기준으로 위로 자란다. */
export function twinFrame(
  boxWidth: number,
  boxHeight: number,
  image: { width: number; height: number },
): TwinFrame {
  const scale = Math.min(boxWidth / image.width, (boxHeight * HEIGHT_SHARE) / image.height);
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
