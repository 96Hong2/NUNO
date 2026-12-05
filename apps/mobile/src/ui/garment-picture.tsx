import type { LegFit } from "@nuno/wardrobe";
import { Image, StyleSheet, View, type ImageSourcePropType } from "react-native";

const percent = (value: number) => `${value * 100}%` as const;

/**
 * 옷 상자를 꽉 채우는 옷 그림. legs 가 있으면 그림을 두 다리 사이 틈에서 갈라 두 절반을 따로 옮겨 그린다.
 * 옮기는 거리와 가르는 자리는 상자 폭 비율이라 상자 크기를 몰라도 된다.
 */
export function GarmentPicture({
  source,
  legs,
  stretched,
  flipped,
  label,
}: {
  source: ImageSourcePropType;
  legs: LegFit | null;
  /** 체형 변형으로 상자 비율이 그림과 달라졌으면 늘려 맞춘다 */
  stretched: boolean;
  flipped?: boolean;
  /** 맞춰 보기 화면처럼 그림 자체에 붙이는 이름 */
  label?: string;
}) {
  const a11y = label ? { role: "img" as const, "aria-label": label } : {};
  if (!legs) {
    return (
      <Image
        {...a11y}
        source={source}
        resizeMode={stretched ? "stretch" : "contain"}
        style={[styles.fill, flipped && styles.flipped]}
      />
    );
  }
  const { split } = legs;
  return (
    <View {...a11y} style={[styles.fill, flipped && styles.flipped]}>
      <View
        style={[styles.half, { left: percent(legs.left), width: percent(split) }]}
        pointerEvents="none"
      >
        <Image
          source={source}
          resizeMode="stretch"
          style={[styles.piece, { left: 0, width: percent(1 / split) }]}
        />
      </View>
      <View
        style={[styles.half, { left: percent(split + legs.right), width: percent(1 - split) }]}
        pointerEvents="none"
      >
        <Image
          source={source}
          resizeMode="stretch"
          style={[
            styles.piece,
            { left: percent(-split / (1 - split)), width: percent(1 / (1 - split)) },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  flipped: { transform: [{ scaleX: -1 }] },
  half: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" },
  piece: { position: "absolute", top: 0, height: "100%" },
});
