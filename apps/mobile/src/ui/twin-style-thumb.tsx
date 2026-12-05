import {
  twinFaceCrop,
  type PresetTwinKey,
  type TwinHair,
  type TwinLandmarks,
  type TwinMakeup,
} from "@nuno/twin";
import { Image, StyleSheet, View } from "react-native";
import { twinAssetsFor, twinMakeupLayer } from "./twin-assets";

interface TwinStyleThumbProps {
  twinKey: PresetTwinKey;
  hair?: TwinHair;
  makeup?: TwinMakeup;
  size: number;
  /** head 는 머리까지, face 는 눈과 입이 크게 보이게 확대한다 */
  zoom: "head" | "face";
  /** 모서리 둥글기. 기본은 원(size 의 절반)이다 */
  radius?: number;
}

/**
 * 「트윈 꾸미기」 헤어, 메이크업 썸네일. 그 헤어 칸의 기본 사진을 얼굴 원과 같은 얼굴 점 계산으로 잘라 보이고,
 * 메이크업을 고르면 덧그림을 같은 비율로 얹는다.
 */
export function TwinStyleThumb({ twinKey, hair, makeup, size, zoom, radius = size / 2 }: TwinStyleThumbProps) {
  const assets = twinAssetsFor(twinKey, hair);
  const crop = twinFaceCrop(assets.landmarks as TwinLandmarks, size, zoom);
  if (!crop)
    return <View style={[styles.box, { width: size, height: size, borderRadius: radius }]} />;
  const { left, top: offsetTop, width, height } = crop;
  const layer = twinMakeupLayer(twinKey, makeup, hair);

  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: radius }]}>
      <Image source={assets.base} style={[styles.layer, { left, top: offsetTop, width, height }]} />
      {layer ? (
        <Image
          source={layer.image}
          style={[
            styles.layer,
            {
              left: left + layer.rect.x * width,
              top: offsetTop + layer.rect.y * height,
              width: layer.rect.width * width,
              height: layer.rect.height * height,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden", backgroundColor: "#F6F5F3" },
  layer: { position: "absolute" },
});
