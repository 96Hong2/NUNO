import { legLengthGrowth } from "./twin-body-warp";
import { DEFAULT_TWIN_PARAMS, TWIN_PARAM_RANGES, clampParam } from "./twin-params";

// 와이어프레임 v31 체형 편집의 배율 기울기. 키가 기본 키에서 1% 달라지면 트윈은 0.9% 커지거나 작아진다.
const HEIGHT_SLOPE = 0.9;

/** 키가 트윈 크기에 주는 배율. 기본 키(162cm)가 1 이다. 범위 밖 키는 끝값으로 자른다. */
export function heightScale(heightCm: number): number {
  const base = DEFAULT_TWIN_PARAMS.heightCm;
  const height = clampParam("heightCm", heightCm);
  return 1 + ((height - base) / base) * HEIGHT_SLOPE;
}

/**
 * 무대 상자에 맞춘 트윈 그림에 곱하는 배율. 기본 키(162cm)가 1 이라 처음 값 트윈은 키 칸이 생기기 전과 같은 크기다.
 * 상자는 위아래를 가장 크게(108%) 늘려도 머리가 잘리지 않을 만큼만 위쪽 여백을 둔다.
 * 그래서 키 배율과 위아래 늘림을 곱한 값이 그 끝값(1.08)을 넘으면 끝값에서 자른다. 줄어드는 쪽은 자르지 않는다.
 * 「다리 길이」 를 늘리면 몸이 그만큼 더 올라가므로, 위아래 늘림과 곱한 값이 끝값을 넘는 만큼 트윈을 줄인다.
 */
export function stageHeightScale(
  heightCm: number,
  stretchY: number = DEFAULT_TWIN_PARAMS.stretchY,
  legLength = 0,
): number {
  const stretch = Math.max(1, clampParam("stretchY", stretchY) / 100);
  const ceiling = TWIN_PARAM_RANGES.stretchY.max / 100 / stretch;
  return Math.min(heightScale(heightCm), Math.max(1, ceiling) / legLengthGrowth(legLength));
}

/**
 * 「치수로 맞추기」 키 칸에 넣은 글자를 키(cm)로 읽는다.
 * 앞뒤 빈칸을 뺀 글자가 숫자만이고 범위(145~185) 안의 정수일 때만 그 값이고, 아니면 null 이다.
 */
export function parseHeightCm(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  const { min, max } = TWIN_PARAM_RANGES.heightCm;
  return value >= min && value <= max ? value : null;
}

/** 트윈 이름 아래 키 글자. 「162cm」 */
export const twinHeightText = (heightCm: number): string => `${heightCm}cm`;
