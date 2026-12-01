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
  type CanvasRef,
  type SkImage,
  type SkPaint,
  type SkPoint,
} from "@shopify/react-native-skia";
import { warpMesh, type PresetTwinKey, type TwinLandmarks, type TwinParams } from "@nuno/twin";
import { useEffect, useMemo, type ReactElement, type RefObject } from "react";
import type { TwinFrame } from "./twin-figure-frame";
import { TWIN_ASSETS } from "./twin-assets";

// 격자 칸 수. 몸은 어깨 곡선이 각지지 않을 만큼만 나누고, 얼굴 둘레는 눈 크기 변형이 걸리도록
// 48칸을 더 긋는다. 꼭짓점은 6천 개 안팎이다.
const GRID = { cols: 24, rows: 32, face: 48 } as const;

/** 그물의 0~1 좌표를 펼칠 사진 자리(그림 좌표) */
export interface TwinDrawRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TwinMeshPoints {
  vertices: SkPoint[];
  textures: SkPoint[];
  indices: number[];
}

/**
 * 막대 값대로 휜 그물을 그림 좌표로 펼친다. 텍스처 좌표는 landmarks `image` 크기 기준이다.
 * 무대와 정면 사진이 이 함수 하나로 같은 모양을 그린다.
 */
export function twinMeshPoints(
  landmarks: TwinLandmarks,
  params: TwinParams,
  rect: TwinDrawRect,
): TwinMeshPoints {
  const mesh = warpMesh(landmarks, params, GRID);
  const { width: imageW, height: imageH } = landmarks.image;
  return {
    vertices: mesh.positions.map((point) =>
      vec(rect.left + point.x * rect.width, rect.top + point.y * rect.height),
    ),
    textures: mesh.textures.map((point) => vec(point.x * imageW, point.y * imageH)),
    indices: mesh.indices,
  };
}

let maskPaint: SkPaint | null = null;

// 마스크 층을 사진 층에 dstIn 으로 겹친다. 마스크는 흑백이라 밝기를 투명도로 바꾼다.
function maskLayerPaint(): SkPaint {
  if (maskPaint === null) {
    maskPaint = Skia.Paint();
    maskPaint.setBlendMode(BlendMode.DstIn);
    maskPaint.setColorFilter(Skia.ColorFilter.MakeLumaColorFilter());
  }
  return maskPaint;
}

export interface TwinFigureLayersInput {
  photo: SkImage;
  mask: SkImage;
  mesh: TwinMeshPoints;
  image: { width: number; height: number };
  background: string;
}

/** 바탕 단색 위에 휜 사진을 그리고 마스크로 인물만 남긴다. 무대 캔버스와 화면 밖 그리기가 같이 쓴다. */
export function twinFigureLayers({
  photo,
  mask,
  mesh,
  image,
  background,
}: TwinFigureLayersInput): ReactElement {
  const imageRect = { x: 0, y: 0, width: image.width, height: image.height };
  return (
    <>
      <Fill color={background} />
      <Group layer>
        <Vertices
          vertices={mesh.vertices}
          textures={mesh.textures}
          indices={mesh.indices}
          mode="triangles"
        >
          <ImageShader image={photo} fit="none" rect={imageRect} />
        </Vertices>
        <Group layer={maskLayerPaint()}>
          <Vertices
            vertices={mesh.vertices}
            textures={mesh.textures}
            indices={mesh.indices}
            mode="triangles"
          >
            <ImageShader image={mask} fit="none" rect={imageRect} />
          </Vertices>
        </Group>
      </Group>
    </>
  );
}

export interface TwinFigureCanvasProps {
  twinKey: PresetTwinKey;
  params: TwinParams;
  frame: TwinFrame;
  background: string;
  /** 사진과 마스크를 읽어 처음 그린 뒤 한 번 부른다. 트윈이 바뀌면 부르는 쪽이 캔버스를 새로 띄운다 */
  onReady: () => void;
  /** 개발 화면이 무대 그림을 makeImageSnapshot 으로 뜰 때 쓴다 */
  canvasRef?: RefObject<CanvasRef | null>;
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
  canvasRef,
}: TwinFigureCanvasProps) {
  const assets = TWIN_ASSETS[twinKey];
  const landmarks = assets.landmarks as TwinLandmarks;
  const photo = useImage(assets.base as number);
  const mask = useImage(assets.mask as number);

  const mesh = useMemo(() => twinMeshPoints(landmarks, params, frame), [landmarks, params, frame]);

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

  return (
    <Canvas ref={canvasRef} style={{ width: frame.boxWidth, height: frame.boxHeight }}>
      {/* 그림 두 장을 받기 전에는 아무것도 그리지 않아 아래 기본 사진이 비친다 */}
      {loaded ? twinFigureLayers({ photo, mask, mesh, image: landmarks.image, background }) : null}
    </Canvas>
  );
}
