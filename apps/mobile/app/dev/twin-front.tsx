import type { CanvasRef } from "@shopify/react-native-skia";
import {
  clampTwinParams,
  DEFAULT_PRESET_TWIN,
  isPresetTwinKey,
  type TwinLandmarks,
} from "@nuno/twin";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { STAGE_PINK } from "../../src/ui/stage-config";
import { twinAssetsFor } from "../../src/ui/twin-assets";
import { TwinFigure } from "../../src/ui/twin-figure";
import { twinFrame } from "../../src/ui/twin-figure-frame";
import { renderTwinFront } from "../../src/ui/twin-front-render";
import { TWIN_FRONT_TOP_PAD } from "../../src/ui/twin-front-layout";
import { Text } from "../../src/ui/text";

// 무대 상자 크기. 「트윈 꾸미기」 무대와 비슷한 크기로 그린다.
const BOX = { width: 360, height: 520 } as const;

/** e2e 가 읽는 결과. 그림은 base64 다. */
export interface DevTwinFrontResult {
  photo: string;
  /** `stage=0` 이면 빈 글자다 */
  stage: string;
  stageBox: { width: number; height: number };
  /** 무대 그림에서 정면 사진과 같은 자리(무대 점 단위) */
  crop: { x: number; y: number; width: number; height: number };
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(text);
}

export default function DevTwinFrontScreen() {
  if (!__DEV__) return <Redirect href="/my" />;
  return <DevTwinFront />;
}

/**
 * 같은 막대 값으로 무대 그림과 정면 사진을 함께 그린다. 주소의 `twin`, `params`(JSON)로 값을 받는다.
 * 무대 그림은 makeImageSnapshot 으로 떠서 정면 사진과 견줄 수 있게 낸다.
 * `stage=0` 이면 무대 없이 정면 사진만 그린다. 무대가 canvaskit 을 싣기 전에 그리는 길을 본다.
 * `repeat=n` 이면 정면 사진을 n 번 연달아 그린 뒤 무대 그림을 뜬다. 그릴 때마다 남는 것이 무대를 깨는지 본다.
 */
function DevTwinFront() {
  const query = useLocalSearchParams<{
    twin?: string;
    params?: string;
    stage?: string;
    repeat?: string;
  }>();
  const withStage = query.stage !== "0";
  const repeat = Math.max(1, Number(query.repeat ?? "1") || 1);
  const twinKey = isPresetTwinKey(query.twin) ? query.twin : DEFAULT_PRESET_TWIN;
  const params = useMemo(
    () => clampTwinParams(query.params ? (JSON.parse(query.params) as unknown) : {}),
    [query.params],
  );
  const landmarks = twinAssetsFor(twinKey, params.hair).landmarks as TwinLandmarks;
  const canvasRef = useRef<CanvasRef>(null);
  const [result, setResult] = useState<DevTwinFrontResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draw = useCallback(() => {
    void (async () => {
      try {
        let photo: Uint8Array = new Uint8Array();
        for (let count = 0; count < repeat; count += 1) {
          photo = await renderTwinFront(twinKey, params);
        }
        let stage: Uint8Array = new Uint8Array();
        if (withStage) {
          // 화면 캔버스 그림은 GPU 텍스처라 바로 인코딩하지 못한다. CPU 그림으로 옮긴 뒤 PNG 로 낸다.
          const snapshot = canvasRef.current?.makeImageSnapshot()?.makeNonTextureImage();
          if (!snapshot) throw new Error("무대 그림을 뜨지 못했어요");
          stage = snapshot.encodeToBytes();
        }
        const frame = twinFrame(BOX.width, BOX.height, landmarks.image, params);
        const pad = frame.height * TWIN_FRONT_TOP_PAD;
        const next: DevTwinFrontResult = {
          photo: toBase64(photo),
          stage: toBase64(stage),
          stageBox: { ...BOX },
          crop: {
            x: frame.left,
            y: frame.top - pad,
            width: frame.width,
            height: frame.height + pad,
          },
        };
        (globalThis as { __nunoTwinFront?: DevTwinFrontResult }).__nunoTwinFront = next;
        setResult(next);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    })();
  }, [twinKey, params, landmarks, withStage, repeat]);

  useEffect(() => {
    if (!withStage) draw();
  }, [withStage, draw]);

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {withStage ? (
        <TwinFigure
          twinKey={twinKey}
          params={params}
          testID="dev-twin-front-stage"
          style={BOX}
          background={STAGE_PINK}
          onReady={draw}
          canvasRef={canvasRef}
        />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {result ? (
        <View testID="dev-twin-front-done">
          <Image
            accessibilityLabel="정면 사진"
            source={{ uri: `data:image/jpeg;base64,${result.photo}` }}
            style={styles.photo}
            resizeMode="contain"
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 15, gap: 12 },
  error: { color: "#B00020" },
  photo: { width: BOX.width, height: BOX.height },
});
