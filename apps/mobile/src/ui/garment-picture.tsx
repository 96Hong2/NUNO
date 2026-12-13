import { legBands, type LegBand, type LegFit } from "@nuno/wardrobe";
import { useCallback, useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type LayoutChangeEvent,
} from "react-native";
import type { GarmentMesh } from "./garment-mesh";
import { GarmentMeshHost } from "./garment-mesh-host";


/**
 * 옷 상자를 꽉 채우는 옷 그림. legs 가 있으면 그림을 가로 띠로 나누고, 띠마다 두 다리 사이 틈에서 갈라 두 절반을 옮겨 그린다.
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
  return <LegPieces a11y={a11y} source={source} legs={legs} flipped={flipped === true} />;
}

/**
 * 다리를 맞춘 옷 그림을 꾸민 트윈과 같은 그물로 휘어 그린다. 그물을 감싼 상자가 옷 상자를 꽉 채운다.
 * 그림을 읽어 그리기 전에는 「stage-piece-loading」 표시를 둔다. e2e 는 이 표시가 사라진 뒤 화면을 찍는다.
 */
export function GarmentMeshPicture({
  source,
  mesh,
  width,
  height,
  flipped,
}: {
  source: ImageSourcePropType;
  mesh: GarmentMesh;
  /** 옷 상자 크기(화면 점) */
  width: number;
  height: number;
  flipped?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onFail = useCallback(() => {
    setFailed(true);
    setReady(true);
  }, []);
  return (
    <View style={[styles.fill, flipped && styles.flipped]} pointerEvents="none">
      {failed ? (
        // Skia 가 읽지 못한 그림은 휘지 않고 그물을 감싼 상자에 늘여 그린다.
        <Image source={source} resizeMode="stretch" style={styles.fill} />
      ) : width > 0 && height > 0 ? (
        <GarmentMeshHost
          source={source}
          mesh={mesh}
          width={width}
          height={height}
          onReady={onReady}
          onFail={onFail}
        />
      ) : null}
      {ready ? null : <View testID="stage-piece-loading" style={styles.piece} />}
    </View>
  );
}

/**
 * 띠마다 두 절반을 옮겨 그린다. 가랑이에서 무릎까지 띠는 기울여(skewX) 줄마다 옮기는 거리를 고르게 늘린다.
 * 기울기는 화소 높이로 정해지므로 상자 크기를 잰 뒤에 그린다.
 */
function LegPieces({
  a11y,
  source,
  legs,
  flipped,
}: {
  a11y: object;
  source: ImageSourcePropType;
  legs: LegFit;
  flipped: boolean;
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((now) => (now?.width === width && now.height === height ? now : { width, height }));
  };
  // 띠 경계와 옮기는 거리를 화소 정수로 맞춘다. 기울인 띠 아래 끝 줄과 다음 띠 위 끝 줄이 같은 자리에 오게 한다.
  const half = (band: LegBand, side: "l" | "r", box: { width: number; height: number }) => {
    const shift = side === "l" ? band.left : band.right;
    const cut = Math.round(legs.split * box.width);
    const top = Math.round(band.top * box.height);
    const height = Math.round(band.bottom * box.height) - top;
    const from = Math.round(shift.from * box.width);
    // 띠 위 끝 줄은 from, 아래 끝 줄은 to 만큼 옮긴다. skewX 는 가운데 줄을 축으로 기울이므로 그 절반만큼 더 옮긴다.
    const lean = Math.round(shift.to * box.width) - from;
    const transform =
      lean === 0
        ? undefined
        : [{ translateX: lean / 2 }, { skewX: `${Math.atan2(lean, height)}rad` }];
    return (
      <View
        key={`${band.top}-${side}`}
        style={[
          styles.half,
          {
            top,
            height,
            left: (side === "l" ? 0 : cut) + from,
            width: side === "l" ? cut : box.width - cut,
          },
          transform && { transform },
        ]}
        pointerEvents="none"
      >
        <Image
          source={source}
          resizeMode="stretch"
          style={[
            styles.piece,
            { top: -top, height: box.height, left: side === "l" ? 0 : -cut, width: box.width },
          ]}
        />
      </View>
    );
  };
  return (
    <View {...a11y} onLayout={onLayout} style={[styles.fill, flipped && styles.flipped]}>
      {size
        ? legBands(legs).flatMap((band) => [half(band, "l", size), half(band, "r", size)])
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  flipped: { transform: [{ scaleX: -1 }] },
  half: { position: "absolute", overflow: "hidden" },
  piece: { position: "absolute" },
});
