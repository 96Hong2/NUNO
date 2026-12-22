import type { PresetTwinKey, TwinLandmarks, TwinParams } from "@nuno/twin";
import { useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { twinAssetsFor, twinMakeupLayer, type TwinMakeupLayer } from "./twin-assets";

interface TwinOutfitPhotoProps {
  twinKey: PresetTwinKey;
  look: Pick<TwinParams, "hair" | "makeup">;
  label: string;
  style?: StyleProp<ViewStyle>;
}

interface PhotoRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 코디 사진 한 장과 그 위 메이크업 덧그림. 덧그림은 코디 사진이 열린 뒤에 얹는다. 먼저 얹으면 얼굴 없이 입술과 볼만 보인다.
 * 웹의 Image 는 늦게 끝난 앞 사진의 열림 신호를 지금 사진의 것으로 넘긴다. 그래서 사진이 바뀌면 key 로 이 부품을 새로 만든다.
 */
function OutfitLayers({
  source,
  rect,
  layer,
}: {
  source: ImageSourcePropType;
  rect: PhotoRect;
  layer: TwinMakeupLayer | null;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Image source={source} onLoad={() => setOpened(true)} style={[styles.layer, rect]} />
      {layer && opened ? (
        <Image
          source={layer.image}
          style={[
            styles.layer,
            {
              left: rect.left + layer.rect.x * rect.width,
              top: rect.top + layer.rect.y * rect.height,
              width: layer.rect.width * rect.width,
              height: layer.rect.height * rect.height,
            },
          ]}
        />
      ) : null}
    </>
  );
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
  const rect = { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };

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
        <OutfitLayers
          key={`${twinKey}/${look.hair ?? ""}`}
          source={assets.outfit}
          rect={rect}
          layer={twinMakeupLayer(twinKey, look.makeup, look.hair)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute" },
});
