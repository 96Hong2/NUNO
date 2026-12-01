import { layered, refKey, type Outfit, type OutfitPiece } from "@nuno/outfit";
import { isDefaultTwinParams, type PresetTwinKey, type TwinParams } from "@nuno/twin";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { lookPhotoOf, type CatalogItem } from "./coordi-catalog";
import { drawnOnStage, onStageConfigChange, showLandmarks, STAGE_PINK } from "./stage-config";
import { garmentFrame, slotBox, type Landmarks } from "./stage-layout";
import { TWIN_ASSETS } from "./twin-assets";
import { TwinFigure } from "./twin-figure";
import { twinFrame } from "./twin-figure-frame";

export { STAGE_PINK } from "./stage-config";

type Box = { x: number; y: number; width: number; height: number };

/**
 * 그림의 가로 / 세로 비율. known 이 있으면 그 값을 쓰고, 없으면 uri 의 그림 크기를 읽는다.
 * undefined 는 아직 읽는 중, null 은 크기를 알 수 없는 그림이다.
 */
export function useImageAspect(uri: string | undefined, known?: number): number | null | undefined {
  const [measured, setMeasured] = useState<{ uri: string; aspect: number | null }>();
  useEffect(() => {
    if (known || !uri) return;
    let live = true;
    Image.getSize(
      uri,
      (width, height) => {
        if (live) setMeasured({ uri, aspect: width > 0 && height > 0 ? width / height : null });
      },
      () => {
        if (live) setMeasured({ uri, aspect: null });
      },
    );
    return () => {
      live = false;
    };
  }, [uri, known]);
  if (known) return known;
  if (!uri) return null;
  return measured?.uri === uri ? measured.aspect : undefined;
}

interface CoordiStageProps {
  twinKey: PresetTwinKey;
  outfit: Outfit;
  catalog: ReadonlyMap<string, CatalogItem>;
  /** 무대 위 옷을 누르면 부른다(겹친 그림일 때만). 작은 카드 그림은 넘기지 않는다. */
  onTapPiece?: (piece: OutfitPiece) => void;
  /** 작은 카드 그림이면 누를 수 없고 개발용 점도 그리지 않는다. */
  thumbnail?: boolean;
  /**
   * 저장한 막대 값. 처음 값이 아니면 착장 사진 대신 꾸민 트윈을 그리고,
   * 옷 그림은 같은 변형을 건 몸 점에 맞춰 놓는다. 「트윈」 칸과 같은 체형으로 보이게 하려고다.
   */
  twinParams?: TwinParams;
}

/**
 * 트윈이 코디를 입은 무대 그림.
 * 추천 코디와 같은 조합이면 착장 사진, 아니면 기본 사진 위에 옷 그림을 아래부터 겹친다.
 */
export function CoordiStage({
  twinKey,
  outfit,
  catalog,
  onTapPiece,
  thumbnail,
  twinParams,
}: CoordiStageProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [warped, setWarped] = useState<number[][] | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => onStageConfigChange(() => setTick((value) => value + 1)), []);

  const assets = TWIN_ASSETS[twinKey];
  const custom = twinParams !== undefined && !isDefaultTwinParams(twinParams);
  const photo = assets.landmarks as Landmarks;
  // 꾸민 트윈은 TwinFigure 와 같은 자리(아래 끝 맞춤)에 그리므로 옷 자리도 그 자리와 옮긴 몸 점으로 잡는다.
  const landmarks: Landmarks = custom && warped ? { ...photo, pose: warped } : photo;
  const aspect = photo.image.width / photo.image.height;
  // 막대 값을 받은 무대(「코디」 칸)는 처음 값이어도 「트윈」 칸과 같은 키 배율 자리에 그린다.
  // 막대 값이 없는 작은 카드와 온보딩 그림은 사진을 상자에 꽉 맞춘다.
  const framed = twinParams !== undefined;
  const figure = twinFrame(size.width, size.height, photo.image, twinParams?.heightCm);
  const photoWidth = framed ? figure.width : Math.min(size.width, size.height * aspect);
  const photoHeight = framed ? figure.height : photoWidth / aspect;
  const left = framed ? figure.left : (size.width - photoWidth) / 2;
  const top = framed ? figure.top : (size.height - photoHeight) / 2;
  const toPx = (box: Box) => ({
    left: left + box.x * photoWidth,
    top: top + box.y * photoHeight,
    width: box.width * photoWidth,
    height: box.height * photoHeight,
  });

  const lookPhoto = custom ? null : lookPhotoOf(twinKey, outfit);
  const pieces = lookPhoto
    ? []
    : layered(outfit).filter((piece) => catalog.has(refKey(piece.ref)) && drawnOnStage(piece));
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };

  return (
    <View
      testID="coordi-stage-box"
      onLayout={onLayout}
      style={styles.stage}
      pointerEvents={thumbnail ? "none" : "auto"}
    >
      {size.width > 0 ? (
        <>
          {custom ? (
            <TwinFigure
              twinKey={twinKey}
              params={twinParams}
              testID="coordi-stage-figure"
              style={StyleSheet.absoluteFill}
              onPose={setWarped}
            />
          ) : (
            <Image
              role="img"
              aria-label={lookPhoto ? "코디를 입은 트윈 사진" : "트윈 기본 사진"}
              source={lookPhoto ?? assets.base}
              resizeMode="contain"
              style={[styles.abs, toPx({ x: 0, y: 0, width: 1, height: 1 })]}
            />
          )}
          {pieces.map((piece) => {
            const item = catalog.get(refKey(piece.ref));
            if (!item) return null;
            return (
              <StagePiece
                key={item.key}
                piece={piece}
                item={item}
                landmarks={landmarks}
                toPx={toPx}
                onTap={onTapPiece}
              />
            );
          })}
          {!thumbnail && showLandmarks() ? (
            <LandmarkOverlay landmarks={landmarks} outfit={outfit} toPx={toPx} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** 무대 위 옷 한 벌. 그림 비율을 안 뒤에 자리를 잡아 보인다. */
function StagePiece({
  piece,
  item,
  landmarks,
  toPx,
  onTap,
}: {
  piece: OutfitPiece;
  item: CatalogItem;
  landmarks: Landmarks;
  toPx: (box: Box) => object;
  onTap?: (piece: OutfitPiece) => void;
}) {
  const uri = typeof item.image === "object" && "uri" in item.image ? item.image.uri : undefined;
  const aspect = useImageAspect(uri, item.aspect);
  const frame = toPx(garmentFrame(piece.category, piece.slot, landmarks, item, aspect ?? null));
  return (
    <Pressable
      testID="stage-piece"
      role={onTap ? "button" : "img"}
      aria-label={`무대의 ${item.name}`}
      disabled={!onTap}
      onPress={() => onTap?.(piece)}
      style={[styles.abs, frame, aspect === undefined && styles.loading]}
    >
      <Image source={item.image} resizeMode="contain" style={styles.fill} />
    </Pressable>
  );
}

/** 개발 빌드 「점 겹쳐 보기」: 어깨와 골반 점, 상의와 하의 기준 상자 */
function LandmarkOverlay({
  landmarks,
  outfit,
  toPx,
}: {
  landmarks: Landmarks;
  outfit: Outfit;
  toPx: (box: Box) => object;
}) {
  const points = [11, 12, 23, 24].map((index) => ({
    index,
    x: landmarks.pose[index]?.[0] ?? 0,
    y: landmarks.pose[index]?.[1] ?? 0,
  }));
  const boxes = outfit
    .filter((piece) => piece.category === "top" || piece.category === "bottom")
    .map((piece) => ({
      key: piece.category,
      box: slotBox(piece.category, piece.slot, landmarks.pose),
    }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {boxes.map(({ key, box }) => (
        <View key={key} testID={`dev-box-${key}`} style={[styles.abs, styles.devBox, toPx(box)]} />
      ))}
      {points.map((point) => (
        <View
          key={point.index}
          testID={`dev-point-${point.index}`}
          style={[
            styles.abs,
            styles.devPoint,
            // 점은 크기 없이 자리만 잡고, 8px 동그라미를 그 자리 가운데에 둔다.
            { ...toPx({ x: point.x, y: point.y, width: 0, height: 0 }), width: 8, height: 8 },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, overflow: "hidden", backgroundColor: STAGE_PINK },
  abs: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  loading: { opacity: 0 },
  devBox: { borderWidth: 1, borderColor: "#1E6BFF" },
  devPoint: {
    width: 8,
    height: 8,
    marginLeft: -4,
    marginTop: -4,
    borderRadius: 4,
    backgroundColor: "#00C853",
  },
});
