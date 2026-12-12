import type { ImageSourcePropType } from "react-native";

/** RN 그림 소스(require 번호, { uri })를 Skia loadData 가 읽는 값으로 바꾼다 */
export function skiaDataSource(source: ImageSourcePropType): number | string {
  if (typeof source === "number") return source;
  const list: readonly { uri?: string }[] = Array.isArray(source) ? source : [source];
  const uri = list[0]?.uri;
  if (uri) return uri;
  throw new Error("옷 그림 주소가 없어요");
}
