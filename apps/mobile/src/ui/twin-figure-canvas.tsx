import {
  BlendMode,
  Canvas,
  Fill,
  Group,
  ImageShader,
  loadData,
  Skia,
  vec,
  Vertices,
  type CanvasRef,
  type SkImage,
  type SkPaint,
  type SkPoint,
} from "@shopify/react-native-skia";
import { warpMesh, type PresetTwinKey, type TwinLandmarks, type TwinParams } from "@nuno/twin";
import { useEffect, useMemo, useState, type ReactElement, type RefObject } from "react";
import type { TwinFrame } from "./twin-figure-frame";
import { twinAssetsFor, twinMakeupLayer, type MakeupRect } from "./twin-assets";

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

/** 메이크업 덧그림과 그 덧그림을 펼칠 텍스처 좌표 사각 */
export interface TwinMakeupTexture {
  image: SkImage;
  rect: { x: number; y: number; width: number; height: number };
}

/**
 * 덧그림 사각(기본 사진 대비 0~1)을 그물 텍스처 좌표로 바꾼다.
 * 기본 사진은 점 image 크기 사각에 fit="none" 으로 가운데 놓이므로 같은 어긋남을 더한다.
 */
export function makeupTexture(
  makeup: SkImage,
  rect: MakeupRect,
  photo: SkImage,
  image: { width: number; height: number },
): TwinMakeupTexture {
  const photoW = photo.width();
  const photoH = photo.height();
  return {
    image: makeup,
    rect: {
      x: (image.width - photoW) / 2 + rect.x * photoW,
      y: (image.height - photoH) / 2 + rect.y * photoH,
      width: rect.width * photoW,
      height: rect.height * photoH,
    },
  };
}

export interface TwinFigureLayersInput {
  photo: SkImage;
  mask: SkImage;
  mesh: TwinMeshPoints;
  image: { width: number; height: number };
  background: string;
  /** 사진 위, 마스크 안에 같은 그물로 덧그리는 메이크업 */
  makeup?: TwinMakeupTexture | null;
}

/**
 * 바탕 단색 위에 휜 사진을 그리고 마스크로 인물만 남긴다. 무대 캔버스와 화면 밖 그리기가 같이 쓴다.
 * 메이크업은 사진과 같은 그물로 그려 막대를 밀어도 얼굴을 따라간다. 덧그림에 이마와 머리 자리가 비어 있어
 * 앞머리를 가리지 않는다.
 */
export function twinFigureLayers({
  photo,
  mask,
  mesh,
  image,
  background,
  makeup,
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
        {makeup ? (
          <Vertices
            vertices={mesh.vertices}
            textures={mesh.textures}
            indices={mesh.indices}
            mode="triangles"
          >
            <ImageShader image={makeup.image} fit="fill" rect={makeup.rect} tx="decal" ty="decal" />
          </Vertices>
        ) : null}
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
 * 그림 하나를 읽는다. 받은 그림이 지금 source 의 것일 때만 돌려준다.
 * 헤어를 빨리 바꿔도 늦게 끝난 앞 그림이 새 칸 자리에 그려지지 않는다.
 */
function useAssetImage(source: unknown): SkImage | null {
  const [state, setState] = useState<{ source: unknown; image: SkImage | null }>({
    source: null,
    image: null,
  });
  useEffect(() => {
    if (source === null || source === undefined) return;
    let live = true;
    void loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data)).then(
      (image) => {
        if (live) setState({ source, image });
      },
    );
    return () => {
      live = false;
    };
  }, [source]);
  return state.source === source ? state.image : null;
}

interface DrawSet {
  photo: SkImage;
  mask: SkImage;
  landmarks: TwinLandmarks;
}

/**
 * 트윈 기본 사진을 그물로 휘어 그린다. 마스크의 밝기를 투명도로 바꿔 인물만 남기고 뒤는 무대색 단색이다.
 * 헤어를 고르면 그 칸의 사진, 마스크, 점으로 그린다. 새 칸 그림을 받는 동안은 앞 칸 그림을 그대로 둔다.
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
  const assets = twinAssetsFor(twinKey, params.hair);
  const photo = useAssetImage(assets.base);
  const mask = useAssetImage(assets.mask);
  const layer = twinMakeupLayer(twinKey, params.makeup);
  const makeupImage = useAssetImage(layer?.image ?? null);

  // 사진과 마스크가 둘 다 지금 칸의 것일 때만 그릴 묶음을 바꾼다. 점도 그때의 칸 점이다.
  const [drawn, setDrawn] = useState<DrawSet | null>(null);
  const landmarks = assets.landmarks as TwinLandmarks;
  useEffect(() => {
    if (photo !== null && mask !== null) setDrawn({ photo, mask, landmarks });
  }, [photo, mask, landmarks]);

  const mesh = useMemo(
    () => (drawn ? twinMeshPoints(drawn.landmarks, params, frame) : null),
    [drawn, params, frame],
  );
  const makeup =
    drawn && layer && makeupImage
      ? makeupTexture(makeupImage, layer.rect, drawn.photo, drawn.landmarks.image)
      : null;

  // 고른 메이크업이 있으면 덧그림까지 받은 뒤에 처음 그렸다고 알린다(정면 사진 비교가 무대를 뜨는 때다).
  const loaded = drawn !== null && (layer === null || makeupImage !== null);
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
      {drawn && mesh
        ? twinFigureLayers({
            photo: drawn.photo,
            mask: drawn.mask,
            mesh,
            image: drawn.landmarks.image,
            background,
            makeup,
          })
        : null}
    </Canvas>
  );
}
