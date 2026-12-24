import { useCallback, useState } from "react";
import { Image, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { bakeGarment } from "./garment-bake";
import { useBaked } from "./garment-bake-cache";
import type { GarmentMesh } from "./garment-mesh";
import { GarmentMeshHost } from "./garment-mesh-host";
import { skiaDataSource } from "./skia-data-source";

/** 옷 상자를 꽉 채우는 옷 그림 */
export function GarmentPicture({
  source,
  stretched,
  flipped,
  label,
}: {
  source: ImageSourcePropType;
  /** 체형 변형으로 상자 비율이 그림과 달라졌으면 늘려 맞춘다 */
  stretched: boolean;
  flipped?: boolean;
  /** 맞춰 보기 화면처럼 그림 자체에 붙이는 이름 */
  label?: string;
}) {
  return (
    <Image
      {...named(label)}
      source={source}
      resizeMode={stretched ? "stretch" : "contain"}
      style={[styles.fill, flipped && styles.flipped]}
    />
  );
}

const named = (label: string | undefined) =>
  label ? { role: "img" as const, "aria-label": label } : {};

/**
 * 꾸미지 않은 트윈에 입힌, 다리를 맞춘 옷. 그물로 늘린 그림을 한 번 구워 두고 그림으로 보인다.
 * 룩북 목록처럼 작은 무대가 여럿인 화면에서 캔버스가 늘지 않는다. 그물을 감싼 상자가 옷 상자를 꽉 채운다.
 */
export function BakedGarmentPicture({
  source,
  mesh,
  meshKey,
  box,
  flipped,
}: {
  source: ImageSourcePropType;
  mesh: GarmentMesh;
  /** 그물이 같으면 같은 글자 */
  meshKey: string;
  /** 늘리기 전 옷 상자(사진 대비 0~1) */
  box: { width: number; height: number };
  flipped?: boolean;
}) {
  const data = skiaDataSource(source);
  const uri = useBaked(`${data} ${meshKey}`, () => bakeGarment(data, mesh, box));
  if (uri === undefined) return <View testID="stage-piece-loading" style={styles.piece} />;
  // 굽지 못하면 다리를 맞추지 않은 옷 그림을 그물을 감싼 상자에 늘여 그린다.
  return <GarmentPicture source={uri === null ? source : { uri }} stretched flipped={flipped} />;
}

/**
 * 다리를 맞춘 옷 그림을 그물 캔버스로 그린다. 꾸민 트윈과 크기를 바꿔 가며 보는 맞춰 보기 화면이 쓴다. 그물을 감싼 상자가 옷 상자를 꽉 채운다.
 * 그림을 읽어 그리기 전에는 「stage-piece-loading」 표시를 둔다. e2e 는 이 표시가 사라진 뒤 화면을 찍는다.
 */
export function GarmentMeshPicture({
  source,
  mesh,
  width,
  height,
  flipped,
  label,
  placeholder,
}: {
  source: ImageSourcePropType;
  mesh: GarmentMesh;
  /** 옷 상자 크기(화면 점) */
  width: number;
  height: number;
  flipped?: boolean;
  /** 맞춰 보기 화면처럼 그림 자체에 붙이는 이름 */
  label?: string;
  /** 캔버스를 그리기 전까지 휘지 않은 그림을 보인다. 끄는 중에 캔버스로 바뀌어도 옷이 사라지지 않는다 */
  placeholder?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const onFail = useCallback(() => {
    setFailed(true);
    setReady(true);
  }, []);
  return (
    <View {...named(label)} style={[styles.fill, flipped && styles.flipped]} pointerEvents="none">
      {placeholder && !ready && !failed ? (
        <Image source={source} resizeMode="stretch" style={[styles.fill, styles.piece]} />
      ) : null}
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

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  flipped: { transform: [{ scaleX: -1 }] },
  piece: { position: "absolute" },
});
