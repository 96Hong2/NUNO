import type { PresetTwinKey, TwinHair, TwinLandmarks, TwinMakeup } from "@nuno/twin";
import { Image, StyleSheet, View } from "react-native";
import { twinAssetsFor, twinMakeupLayer } from "./twin-assets";

interface TwinStyleThumbProps {
  twinKey: PresetTwinKey;
  hair?: TwinHair;
  makeup?: TwinMakeup;
  size: number;
  /** head 는 머리까지, face 는 눈과 입이 크게 보이게 확대한다 */
  zoom: "head" | "face";
}

// 얼굴 점 높이 대비 원 안에 보일 높이와 가운데를 얼굴 가운데에서 올릴 몫.
const ZOOM = {
  head: { span: 2.6, lift: 0.28 },
  face: { span: 1.45, lift: 0.04 },
} as const;

/**
 * 「트윈 꾸미기」 헤어, 메이크업 썸네일. 그 헤어 칸의 기본 사진을 얼굴 점 기준으로 확대해 보이고,
 * 메이크업을 고르면 덧그림을 같은 비율로 얹는다.
 */
export function TwinStyleThumb({ twinKey, hair, makeup, size, zoom }: TwinStyleThumbProps) {
  const assets = twinAssetsFor(twinKey, hair);
  const landmarks = assets.landmarks as TwinLandmarks;
  const xs = landmarks.face.map((point) => point[0] ?? 0);
  const ys = landmarks.face.map((point) => point[1] ?? 0);
  const top = Math.min(...ys);
  const faceHeight = Math.max(...ys) - top;
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const { span, lift } = ZOOM[zoom];
  const centerY = top + faceHeight * (0.5 - lift);
  const height = size / (faceHeight * span);
  const width = height * (landmarks.image.width / landmarks.image.height);
  const left = size / 2 - centerX * width;
  const offsetTop = size / 2 - centerY * height;
  const layer = twinMakeupLayer(twinKey, makeup, hair);

  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: size / 2 }]}>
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
