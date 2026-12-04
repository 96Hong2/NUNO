import { twinFaceCrop, type PresetTwinKey, type TwinHair, type TwinLandmarks } from "@nuno/twin";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { twinAssetsFor } from "./twin-assets";
import { useTwinHairs } from "./use-twin-hairs";

interface TwinFaceProps {
  twinKey: PresetTwinKey;
  /** 원 지름 */
  size: number;
  /** 보일 헤어 칸. 없으면 그 트윈에 저장한 헤어 칸이다 */
  hair?: TwinHair;
  style?: StyleProp<ViewStyle>;
  /** 없으면 twin-face-<트윈 키>. e2e 가 원 자리와 사진 자리를 이 이름으로 잰다 */
  testID?: string;
  /** 없으면 twin-face-<트윈 키>-image */
  imageTestID?: string;
}

/**
 * 트윈 얼굴 원. 그 헤어 칸 사진을 얼굴 점 기준으로 잘라 어느 트윈이든 얼굴 폭과 눈 높이가 같다.
 * 얼굴 원이 나오는 모든 화면이 이 부품 하나를 쓴다.
 */
export function TwinFace({ twinKey, size, hair, style, testID, imageTestID }: TwinFaceProps) {
  const twinHairs = useTwinHairs();
  const assets = twinAssetsFor(twinKey, hair ?? twinHairs[twinKey]);
  const crop = twinFaceCrop(assets.landmarks as TwinLandmarks, size);
  return (
    <View
      testID={testID ?? `twin-face-${twinKey}`}
      style={[styles.face, { width: size, height: size, borderRadius: size / 2 }, style]}
    >
      {crop ? (
        <Image
          testID={imageTestID ?? `twin-face-${twinKey}-image`}
          source={assets.base}
          style={[
            styles.image,
            { left: crop.left, top: crop.top, width: crop.width, height: crop.height },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  face: { overflow: "hidden", backgroundColor: "#F2F1EF" },
  image: { position: "absolute" },
});
