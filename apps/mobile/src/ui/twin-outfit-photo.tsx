import type { PresetTwinKey, TwinLandmarks, TwinParams } from "@nuno/twin";
import { useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { twinAssetsFor, twinMakeupLayer } from "./twin-assets";

interface TwinOutfitPhotoProps {
  twinKey: PresetTwinKey;
  look: Pick<TwinParams, "hair" | "makeup">;
  label: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * 홈 무대의 기본 코디 사진. 고른 헤어 칸의 코디 사진을 상자 안에 비율 그대로 넣고,
 * 고른 메이크업 덧그림을 같은 비율 자리에 얹는다. 코디 사진은 기본 사진과 같은 구도다.
 */
export function TwinOutfitPhoto({ twinKey, look, label, style }: TwinOutfitPhotoProps) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const assets = twinAssetsFor(twinKey, look.hair);
  const { image } = assets.landmarks as TwinLandmarks;
  const aspect = image.width / image.height;
  const width = Math.min(box.width, box.height * aspect);
  const height = width / aspect;
  const left = (box.width - width) / 2;
  const top = (box.height - height) / 2;
  const layer = twinMakeupLayer(twinKey, look.makeup, look.hair);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout;
    setBox((current) =>
      current.width === next.width && current.height === next.height
        ? current
        : { width: next.width, height: next.height },
    );
  };

  return (
    <View style={style} onLayout={onLayout} role="img" aria-label={label}>
      {box.width > 0 ? (
        <>
          <Image source={assets.outfit} style={[styles.layer, { left, top, width, height }]} />
          {layer ? (
            <Image
              source={layer.image}
              style={[
                styles.layer,
                {
                  left: left + layer.rect.x * width,
                  top: top + layer.rect.y * height,
                  width: layer.rect.width * width,
                  height: layer.rect.height * height,
                },
              ]}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute" },
});
