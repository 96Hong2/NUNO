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
 * 무대 상자에 맞춘 트윈 그림에 곱하는 배율. 가장 큰 키가 1 이다.
 * 가장 큰 키에 위아래 108% 를 더해도 머리가 상자 위로 잘리지 않게 다른 키는 그보다 작게 그린다.
 */
export function stageHeightScale(heightCm: number): number {
  return heightScale(heightCm) / heightScale(TWIN_PARAM_RANGES.heightCm.max);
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
