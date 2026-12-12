import {
  describeTwinParams,
  warpPose,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinParams,
} from "@nuno/twin";
import type { CanvasRef } from "@shopify/react-native-skia";
import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import {
  Image,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { STAGE_PINK } from "./stage-config";
import { twinAssetsFor } from "./twin-assets";
import { twinFrame } from "./twin-figure-frame";
import { TwinFigureHost } from "./twin-figure-host";
import type { StageView } from "./twin-stage-zoom";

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
  /** 캔버스가 처음 그린 뒤 부른다 */
  onReady?: () => void;
  /** 개발 화면이 무대 그림을 makeImageSnapshot 으로 뜰 때 쓴다 */
  canvasRef?: RefObject<CanvasRef | null>;
  /** 지금 그리지 않아도 미리 받아 둘 헤어와 메이크업. 「처음과 비교」 를 오가도 바로 그린다 */
  hold?: Pick<TwinParams, "hair" | "makeup">;
  /** 「트윈 꾸미기」 무대의 확대 배율과 옮김. 캔버스 안에서 사진을 다시 그려 확대한다. 없으면 확대하지 않는다 */
  view?: StageView;
}

/**
 * 막대 값대로 휜 트윈 그림. 「트윈」 칸, 「트윈 꾸미기」, 체형 편집이 같이 쓴다.
 * 고른 헤어 칸의 사진으로 그리고, 고른 메이크업을 얼굴에 덧그린다.
 * 캔버스가 그리기 전에는 기본 사진을 그대로 보인다. 접근 이름으로 지금 막대 값을 낸다.
 */
export function TwinFigure({
  twinKey,
  params,
  testID,
  style,
  background = STAGE_PINK,
  onPose,
  onReady,
  canvasRef,
  hold,
  view,
}: TwinFigureProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [readyKey, setReadyKey] = useState<PresetTwinKey | null>(null);
  const assets = twinAssetsFor(twinKey, params.hair);
  const landmarks = assets.landmarks as TwinLandmarks;
  const frame = useMemo(
    () =>
      twinFrame(size.width, size.height, landmarks.image, {
        heightCm: params.heightCm,
        stretchY: params.stretchY,
        legLength: params.legLength,
      }),
    [size.width, size.height, landmarks, params.heightCm, params.stretchY, params.legLength],
  );
  const ready = readyKey === twinKey;
  // 캔버스를 그리기 전 기본 사진도 캔버스와 같은 자리에 같은 배율로 놓는다.
  const zoom = view?.zoom ?? 1;
  const placeholder = {
    left: frame.boxWidth / 2 + (view?.pan.x ?? 0) + (frame.left - frame.boxWidth / 2) * zoom,
    top: frame.boxHeight / 2 + (view?.pan.y ?? 0) + (frame.top - frame.boxHeight / 2) * zoom,
    width: frame.width * zoom,
    height: frame.height * zoom,
  };
  const markReady = useCallback(() => {
    setReadyKey(twinKey);
    onReady?.();
  }, [twinKey, onReady]);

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
          style={[styles.layer, placeholder]}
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
            canvasRef={canvasRef}
            hold={hold}
            view={view}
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
