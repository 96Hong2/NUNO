import {
  Blend,
  BlendMode,
  Canvas,
  BlurStyle,
  Fill,
  FilterMode,
  Group,
  ImageShader,
  loadData,
  MipmapMode,
  RadialGradient,
  Skia,
  vec,
  Vertices,
  type CanvasRef,
  type SkImage,
  type SkPaint,
  type SkPoint,
} from "@shopify/react-native-skia";
import {
  warpMesh,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinMesh,
  type TwinParams,
} from "@nuno/twin";
import { useEffect, useMemo, useState, type ReactElement, type RefObject } from "react";
import type { TwinFrame } from "./twin-figure-frame";
import type { StageView } from "./twin-stage-zoom";
import { TWIN_ASSETS, twinAssetsFor, twinMakeupLayer, type TwinMakeupLayer } from "./twin-assets";

// 격자 칸 수. 몸은 어깨 곡선이 각지지 않을 만큼만 나누고, 얼굴 둘레는 눈, 코, 입 변형이 꺾여 보이지 않게
// 96칸을 더 긋는다. 한 칸이 원본 1.5~2px 이고 꼭짓점은 1만 6천 개 안팎이다.
const GRID = { cols: 24, rows: 32, face: 96 } as const;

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
  return {
    vertices: mesh.positions.map((point) =>
      vec(rect.left + point.x * rect.width, rect.top + point.y * rect.height),
    ),
    ...meshTextures(landmarks, mesh),
  };
}

// 그물의 사진 자리와 삼각형 번호는 얼굴 점과 격자로만 정해져 막대 값이 바뀌어도 같다.
// 막대를 미는 동안 같은 배열을 다시 쓰도록 사진 점마다 한 벌만 둔다.
const textureCache = new WeakMap<TwinLandmarks, Pick<TwinMeshPoints, "textures" | "indices">>();

function meshTextures(
  landmarks: TwinLandmarks,
  mesh: TwinMesh,
): Pick<TwinMeshPoints, "textures" | "indices"> {
  const cached = textureCache.get(landmarks);
  if (cached && cached.textures.length === mesh.textures.length) return cached;
  const { width: imageW, height: imageH } = landmarks.image;
  const made = {
    textures: mesh.textures.map((point) => vec(point.x * imageW, point.y * imageH)),
    indices: mesh.indices,
  };
  textureCache.set(landmarks, made);
  return made;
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

/** 얼굴 안쪽 다각형 가장자리를 흐리는 폭(사진 픽셀) */
const MAKEUP_EDGE_BLUR = 4;

/**
 * 덧그림을 얼굴 안쪽 다각형으로 잘라 새 그림으로 만들고, 그물 텍스처 좌표의 사각과 함께 돌려준다.
 * 기본 사진은 점 image 크기 사각에 꽉 채워 펼치므로, 사진 비율 사각에 image 크기를 곱한다.
 * 돌려준 그림은 부른 쪽이 다 쓴 뒤 dispose 한다. 자르지 못하면 null 이다.
 */
export function makeupTexture(
  makeup: SkImage,
  layer: TwinMakeupLayer,
  image: { width: number; height: number },
): TwinMakeupTexture | null {
  const width = makeup.width();
  const height = makeup.height();
  const rect = {
    x: layer.rect.x * layer.photo.width,
    y: layer.rect.y * layer.photo.height,
    width: layer.rect.width * layer.photo.width,
    height: layer.rect.height * layer.photo.height,
  };
  const scaleX = width / rect.width;
  const scaleY = height / rect.height;
  const path = Skia.Path.Polygon(
    layer.clip.map((point) => vec((point.x - rect.x) * scaleX, (point.y - rect.y) * scaleY)),
    true,
  );
  const surface = Skia.Surface.Make(width, height);
  if (surface === null) {
    path.dispose();
    return null;
  }
  // 다각형 밖을 지우되 가장자리를 흐리게 해, 피부 보정 덧그림이 눈썹 줄에서 각진 띠로 보이지 않게 한다.
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color("transparent"));
  canvas.drawImage(makeup, 0, 0);
  const edge = Skia.Paint();
  edge.setBlendMode(BlendMode.DstIn);
  edge.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, MAKEUP_EDGE_BLUR * scaleX, true));
  canvas.drawPath(path, edge);
  surface.flush();
  const clipped = surface.makeImageSnapshot();
  surface.dispose();
  edge.dispose();
  path.dispose();
  return {
    image: clipped,
    rect: {
      x: (rect.x / layer.photo.width) * image.width,
      y: (rect.y / layer.photo.height) * image.height,
      width: (rect.width / layer.photo.width) * image.width,
      height: (rect.height / layer.photo.height) * image.height,
    },
  };
}

export interface TwinFigureLayersInput {
  photo: SkImage;
  mask: SkImage;
  mesh: TwinMeshPoints;
  image: { width: number; height: number };
  background: string;
  /** 사진 위, 메이크업 아래에 같은 그물로 겹쳐 그리는 얼굴 확대용 그림 */
  face?: TwinFaceTexture | null;
  /** 사진 위, 마스크 안에 같은 그물로 덧그리는 메이크업 */
  makeup?: TwinMakeupTexture | null;
}

/** 얼굴 확대용 그림과 그 그림을 펼칠 텍스처 좌표 사각(사진 픽셀) */
export interface TwinFaceTexture {
  image: SkImage;
  rect: { x: number; y: number; width: number; height: number };
}

// 얼굴 확대용 그림은 자른 사각에 맞춘 타원 안쪽만 그대로 보이고, 바깥 띠에서 사진으로 흐려진다.
// 얼굴 윤곽은 타원 반지름의 0.65 안에 들어 흐린 띠는 머리카락과 목에 걸린다.
const FACE_FEATHER_COLORS = ["#000000ff", "#000000ff", "#00000000"];
const FACE_FEATHER_STOPS = [0, 0.72, 0.97];
// 확대용 그림은 화면에서 줄여 그리는 일이 많아 밉맵으로 표본을 뽑아 계단이 지지 않게 한다.
const FACE_SAMPLING = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

// 텍스처 좌표와 삼각형 번호는 막대를 밀어도 같은 배열이라, 자른 사각마다 고른 삼각형을 한 벌만 둔다.
const faceIndicesCache = new WeakMap<
  TwinFaceTexture["rect"],
  { textures: readonly { x: number; y: number }[]; indices: number[] }
>();

/**
 * 텍스처 좌표(사진 픽셀)가 사각에 걸치는 삼각형만 남긴 indices.
 * 얼굴 확대용 그림은 얼굴 둘레에만 있어, 몸 전체 그물을 한 번 더 그리지 않고 이 삼각형만 그린다.
 */
function indicesOver(mesh: TwinMeshPoints, rect: TwinFaceTexture["rect"]): number[] {
  const textures: readonly { x: number; y: number }[] = mesh.textures;
  const cached = faceIndicesCache.get(rect);
  if (cached?.textures === textures) return cached.indices;
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const picked: number[] = [];
  for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const a = textures[mesh.indices[i] ?? -1];
    const b = textures[mesh.indices[i + 1] ?? -1];
    const c = textures[mesh.indices[i + 2] ?? -1];
    if (!a || !b || !c) continue;
    if (Math.max(a.x, b.x, c.x) < rect.x || Math.min(a.x, b.x, c.x) > right) continue;
    if (Math.max(a.y, b.y, c.y) < rect.y || Math.min(a.y, b.y, c.y) > bottom) continue;
    picked.push(...mesh.indices.slice(i, i + 3));
  }
  faceIndicesCache.set(rect, { textures, indices: picked });
  return picked;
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
  face,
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
          <ImageShader image={photo} fit="fill" rect={imageRect} />
        </Vertices>
        {face ? (
          <Vertices
            vertices={mesh.vertices}
            textures={mesh.textures}
            indices={indicesOver(mesh, face.rect)}
            mode="triangles"
          >
            {/* 첫 자식(그림)에 둘째 자식(타원 그러데이션)의 투명도를 곱한다 */}
            <Blend mode="dstIn">
              <ImageShader
                image={face.image}
                fit="fill"
                rect={face.rect}
                tx="decal"
                ty="decal"
                sampling={FACE_SAMPLING}
              />
              <RadialGradient
                c={vec(0, 0)}
                r={face.rect.width / 2}
                colors={FACE_FEATHER_COLORS}
                positions={FACE_FEATHER_STOPS}
                transform={[
                  { translateX: face.rect.x + face.rect.width / 2 },
                  { translateY: face.rect.y + face.rect.height / 2 },
                  { scaleY: face.rect.height / face.rect.width },
                ]}
              />
            </Blend>
          </Vertices>
        ) : null}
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
            <ImageShader image={mask} fit="fill" rect={imageRect} />
          </Vertices>
        </Group>
      </Group>
    </>
  );
}

export interface TwinFigureCanvasProps {
  twinKey: PresetTwinKey;
  params: TwinParams;
  /** 지금 그리지 않아도 붙들어 둘 모습. 「트윈 꾸미기」 가 꾸미는 중인 헤어와 메이크업을 넘긴다 */
  hold?: Pick<TwinParams, "hair" | "makeup">;
  frame: TwinFrame;
  background: string;
  /** 사진과 마스크를 읽어 처음 그린 뒤 한 번 부른다. 트윈이 바뀌면 부르는 쪽이 캔버스를 새로 띄운다 */
  onReady: () => void;
  /** 개발 화면이 무대 그림을 makeImageSnapshot 으로 뜰 때 쓴다 */
  canvasRef?: RefObject<CanvasRef | null>;
  /** 무대 확대 배율과 옮김. 없으면 확대하지 않는다 */
  view?: StageView;
}

/**
 * 무대 확대를 캔버스 안 그리기 변환으로 바꾼다. 뷰 transform(옮긴 뒤 상자 가운데 기준으로 키우기)과 같은 자리,
 * 같은 크기다. 이미 그린 그림을 늘리지 않고 사진에서 다시 그려, 확대해도 사진 해상도만큼 또렷하다.
 */
export function stageViewTransform(
  view: StageView | undefined,
  frame: Pick<TwinFrame, "boxWidth" | "boxHeight">,
) {
  if (!view || (view.zoom === 1 && view.pan.x === 0 && view.pan.y === 0)) return undefined;
  const { zoom, pan } = view;
  return [
    { translateX: (frame.boxWidth / 2) * (1 - zoom) + pan.x },
    { translateY: (frame.boxHeight / 2) * (1 - zoom) + pan.y },
    { scale: zoom },
  ];
}

interface ImageEntry {
  image: Promise<SkImage | null>;
  refs: number;
}

/** 읽은 그림을 붙든 손잡이. 다 쓰면 release 한다 */
interface ImageHandle {
  image: Promise<SkImage | null>;
  release: () => void;
}

/** 붙든 곳이 없어진 그림을 푸는 데 기다리는 시간 */
const DISPOSE_DELAY_MS = 1000;

// 그림 자산 하나를 한 번만 읽어 나눠 쓴다. 붙든 곳이 없어지면 풀어(dispose) 웹 메모리가 쌓이지 않게 한다.
const images = new Map<unknown, ImageEntry>();

function retainImage(source: unknown): ImageHandle {
  let entry = images.get(source);
  if (!entry) {
    entry = {
      image: loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data)).catch(
        () => null,
      ),
      refs: 0,
    };
    images.set(source, entry);
  }
  const held = entry;
  held.refs += 1;
  let released = false;
  return {
    image: held.image,
    release: () => {
      if (released) return;
      released = true;
      held.refs -= 1;
      if (held.refs > 0) return;
      // 캔버스가 앞 그림으로 한 번 더 그릴 수 있어 조금 기다렸다 푼다. 그사이 다시 붙들면 그대로 둔다.
      setTimeout(() => {
        if (held.refs > 0 || images.get(source) !== held) return;
        images.delete(source);
        void held.image.then((image) => image?.dispose());
      }, DISPOSE_DELAY_MS);
    },
  };
}

interface DrawSet {
  photo: SkImage;
  mask: SkImage;
  landmarks: TwinLandmarks;
  face: TwinFaceTexture | null;
  makeup: TwinMakeupTexture | null;
  release: () => void;
}

/** 이 배율부터 얼굴 확대용 그림을 겹친다. 그 아래에서는 사진 해상도로도 흐려 보이지 않는다 */
const FACE_DETAIL_ZOOM = 2;

/**
 * 트윈 기본 사진을 그물로 휘어 그린다. 마스크의 밝기를 투명도로 바꿔 인물만 남기고 뒤는 무대색 단색이다.
 * 헤어를 고르면 그 칸의 사진, 마스크, 점으로 그린다. 새 칸 그림을 받는 동안은 앞 칸 그림을 그대로 둔다.
 * hold 의 헤어와 메이크업, 트윈 기본 그림은 화면에 없어도 붙들어 「처음과 비교」 를 바로 그린다.
 * 웹에서는 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(twin-figure-host.web.tsx).
 */
export default function TwinFigureCanvas({
  twinKey,
  params,
  hold,
  frame,
  background,
  onReady,
  canvasRef,
  view,
}: TwinFigureCanvasProps) {
  const { hair, makeup: makeupKey } = params;
  const [drawn, setDrawn] = useState<DrawSet | null>(null);
  const faceDetail = (view?.zoom ?? 1) >= FACE_DETAIL_ZOOM;

  // 그릴 칸의 사진, 마스크, 덧그림을 다 받은 뒤에만 그릴 묶음을 바꾼다. 점도 그때의 칸 점이다.
  // 얼굴 확대용 그림은 확대했을 때만 받는다. 받지 못하면 사진만으로 그린다.
  useEffect(() => {
    const assets = twinAssetsFor(twinKey, hair);
    const layer = twinMakeupLayer(twinKey, makeupKey, hair);
    const face = faceDetail ? assets.face : null;
    // 칸 순서는 사진, 마스크, 얼굴 확대용 그림, 덧그림이다. 쓰지 않는 칸은 null 이다.
    const handles = [assets.base, assets.mask, face?.image, layer?.image].map((source) =>
      source === undefined ? null : retainImage(source),
    );
    let live = true;
    let owned = false;
    const pending = handles.map((handle) => handle?.image ?? Promise.resolve(null));
    void Promise.all(pending).then(([photo, mask, faceImage, makeupImage]) => {
      if (!live || !photo || !mask) return;
      const landmarks = assets.landmarks as TwinLandmarks;
      const makeup =
        layer && makeupImage ? makeupTexture(makeupImage, layer, landmarks.image) : null;
      owned = true;
      setDrawn({
        photo,
        mask,
        landmarks,
        face: face && faceImage ? { image: faceImage, rect: face.rect } : null,
        makeup,
        release: () => {
          for (const handle of handles) handle?.release();
          if (makeup) setTimeout(() => makeup.image.dispose(), DISPOSE_DELAY_MS);
        },
      });
    });
    return () => {
      live = false;
      if (!owned) for (const handle of handles) handle?.release();
    };
  }, [twinKey, hair, makeupKey, faceDetail]);

  // 앞 묶음은 새 묶음이 그려진 뒤나 캔버스가 내려갈 때 푼다.
  useEffect(() => () => drawn?.release(), [drawn]);

  // 처음 모습과 hold 의 모습 그림을 붙들어 둔다.
  const holdHair = hold?.hair;
  const holdMakeup = hold?.makeup;
  useEffect(() => {
    const plain = TWIN_ASSETS[twinKey];
    const held = twinAssetsFor(twinKey, holdHair);
    const layer = twinMakeupLayer(twinKey, holdMakeup, holdHair);
    const handles = [
      plain.base,
      plain.mask,
      held.base,
      held.mask,
      ...(layer ? [layer.image] : []),
    ].map(retainImage);
    return () => {
      for (const handle of handles) handle.release();
    };
  }, [twinKey, holdHair, holdMakeup]);

  const mesh = useMemo(
    () => (drawn ? twinMeshPoints(drawn.landmarks, params, frame) : null),
    [drawn, params, frame],
  );

  const loaded = drawn !== null;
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
      {/* 그림을 받기 전에는 아무것도 그리지 않아 아래 기본 사진이 비친다. 바탕 Fill 은 변환과 상관없이 캔버스를 다 채운다 */}
      {drawn && mesh ? (
        <Group transform={stageViewTransform(view, frame)}>
          {twinFigureLayers({
            photo: drawn.photo,
            mask: drawn.mask,
            mesh,
            image: drawn.landmarks.image,
            background,
            face: drawn.face,
            makeup: drawn.makeup,
          })}
        </Group>
      ) : null}
    </Canvas>
  );
}
