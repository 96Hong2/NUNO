import {
  describeTwinParams,
  warpPose,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinParams,
} from "@nuno/twin";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { STAGE_PINK } from "./stage-config";
import { TWIN_ASSETS } from "./twin-assets";
import { twinFrame } from "./twin-figure-frame";
import { TwinFigureHost } from "./twin-figure-host";

interface TwinFigureProps {
  twinKey: PresetTwinKey;
  params: TwinParams;
  /** 캔버스가 처음 그린 뒤에는 끝에 「-ready」 를 붙인다. e2e 는 그 뒤에 화면을 찍는다 */
  testID: string;
  style?: StyleProp<ViewStyle>;
  /** 무대 바탕색 */
  background?: string;
  /** 막대 값대로 옮긴 몸 점(사진 대비 0~1). 옷 그림을 꾸민 트윈에 맞춰 놓을 때 쓴다 */
  onPose?: (pose: number[][]) => void;
}

/**
 * 막대 값대로 휜 트윈 그림. 「트윈」 칸, 「트윈 꾸미기」, 체형 편집이 같이 쓴다.
 * 캔버스가 그리기 전에는 기본 사진을 그대로 보인다. 접근 이름으로 지금 막대 값을 낸다.
 */
export function TwinFigure({
  twinKey,
  params,
  testID,
  style,
  background = STAGE_PINK,
  onPose,
}: TwinFigureProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [readyKey, setReadyKey] = useState<PresetTwinKey | null>(null);
  const assets = TWIN_ASSETS[twinKey];
  const landmarks = assets.landmarks as TwinLandmarks;
  const frame = useMemo(
    () =>
      twinFrame(size.width, size.height, landmarks.image, {
        heightCm: params.heightCm,
        stretchY: params.stretchY,
      }),
    [size.width, size.height, landmarks, params.heightCm, params.stretchY],
  );
  const ready = readyKey === twinKey;
  const markReady = useCallback(() => setReadyKey(twinKey), [twinKey]);

  useEffect(() => {
    onPose?.(warpPose(landmarks, params));
  }, [onPose, landmarks, params]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  };

  return (
    <View
      testID={ready ? `${testID}-ready` : testID}
      role="img"
      aria-label={describeTwinParams(params)}
      onLayout={onLayout}
      style={[styles.box, { backgroundColor: background }, style]}
    >
      {ready ? null : (
        <Image
          source={assets.base}
          style={[
            styles.layer,
            { left: frame.left, top: frame.top, width: frame.width, height: frame.height },
          ]}
        />
      )}
      {size.width > 0 && size.height > 0 ? (
        <View style={styles.canvas} pointerEvents="none">
          {/* 트윈이 바뀌면 캔버스를 새로 띄워, 앞 트윈 그림을 새 트윈 그물로 그리지 않게 한다 */}
          <TwinFigureHost
            key={twinKey}
            twinKey={twinKey}
            params={params}
            frame={frame}
            background={background}
            onReady={markReady}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  layer: { position: "absolute" },
  canvas: { ...StyleSheet.absoluteFill },
});
