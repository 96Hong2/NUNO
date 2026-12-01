import {
  BlendMode,
  Canvas,
  Fill,
  Group,
  ImageShader,
  Skia,
  useImage,
  vec,
  Vertices,
} from "@shopify/react-native-skia";
import { warpMesh, type PresetTwinKey, type TwinLandmarks, type TwinParams } from "@nuno/twin";
import { useEffect, useMemo } from "react";
import type { TwinFrame } from "./twin-figure-frame";
import { TWIN_ASSETS } from "./twin-assets";

// 격자 칸 수. 얼굴과 어깨 곡선이 각지지 않을 만큼 잘게 나누되 꼭짓점이 1000개를 넘지 않게 둔다.
const GRID = { cols: 24, rows: 32 } as const;

export interface TwinFigureCanvasProps {
  twinKey: PresetTwinKey;
  params: TwinParams;
  frame: TwinFrame;
  background: string;
  /** 사진과 마스크를 읽어 처음 그린 뒤 한 번 부른다 */
  onReady: () => void;
}

/**
 * 트윈 기본 사진을 그물로 휘어 그린다. 마스크의 밝기를 투명도로 바꿔 인물만 남기고 뒤는 무대색 단색이다.
 * 웹에서는 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(twin-figure-host.web.tsx).
 */
export default function TwinFigureCanvas({
  twinKey,
  params,
  frame,
  background,
  onReady,
}: TwinFigureCanvasProps) {
  const assets = TWIN_ASSETS[twinKey];
  const landmarks = assets.landmarks as TwinLandmarks;
  const photo = useImage(assets.base as number);
  const mask = useImage(assets.mask as number);

  const mesh = useMemo(() => warpMesh(landmarks, params, GRID), [landmarks, params]);
  const { width: imageW, height: imageH } = landmarks.image;
  const vertices = useMemo(
    () =>
      mesh.positions.map((point) =>
        vec(frame.left + point.x * frame.width, frame.top + point.y * frame.height),
      ),
    [mesh, frame],
  );
  const textures = useMemo(
    () => mesh.textures.map((point) => vec(point.x * imageW, point.y * imageH)),
    [mesh, imageW, imageH],
  );
  // 마스크 층을 사진 층에 dstIn 으로 겹친다. 마스크는 흑백이라 밝기를 투명도로 바꾼다.
  const maskPaint = useMemo(() => {
    const paint = Skia.Paint();
    paint.setBlendMode(BlendMode.DstIn);
    paint.setColorFilter(Skia.ColorFilter.MakeLumaColorFilter());
    return paint;
  }, []);

  const loaded = photo !== null && mask !== null;
  useEffect(() => {
    if (!loaded) return;
    // 캔버스는 다음 화면 갱신 때 그린다. 두 번 기다려 그린 뒤에 알린다.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(onReady);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [loaded, onReady]);

  const imageRect = { x: 0, y: 0, width: imageW, height: imageH };
  return (
    <Canvas style={{ width: frame.boxWidth, height: frame.boxHeight }}>
      <Fill color={background} />
      {loaded ? (
        <Group layer>
          <Vertices vertices={vertices} textures={textures} indices={mesh.indices} mode="triangles">
            <ImageShader image={photo} fit="none" rect={imageRect} />
          </Vertices>
          <Group layer={maskPaint}>
            <Vertices
              vertices={vertices}
              textures={textures}
              indices={mesh.indices}
              mode="triangles"
            >
              <ImageShader image={mask} fit="none" rect={imageRect} />
            </Vertices>
          </Group>
        </Group>
      ) : null}
    </Canvas>
  );
}
