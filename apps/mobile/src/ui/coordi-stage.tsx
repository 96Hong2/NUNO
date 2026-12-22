import { layered, NO_ADJUST, refKey, type Outfit, type OutfitPiece } from "@nuno/outfit";
import {
  isDefaultTwinParams,
  pointsOnMesh,
  warpBox,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinParams,
  type TwinPoint,
} from "@nuno/twin";
import type { LegOutline } from "@nuno/wardrobe";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Image,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from "react-native";
import { lookPhotoOf, type CatalogItem } from "./coordi-catalog";
import { useGarmentAlpha } from "./garment-alpha";
import { garmentMesh } from "./garment-mesh";
import { BakedGarmentPicture, GarmentMeshPicture, GarmentPicture } from "./garment-picture";
import { drawnOnStage, onStageConfigChange, showLandmarks, STAGE_PINK } from "./stage-config";
import {
  garmentFrame,
  garmentLegs,
  legFitCandidate,
  slotBox,
  type Landmarks,
} from "./stage-layout";
import { twinAssetsFor } from "./twin-assets";
import { TwinFigure } from "./twin-figure";
import { twinFrame, twinMeshOf } from "./twin-figure-frame";

export { STAGE_PINK } from "./stage-config";

type Box = { x: number; y: number; width: number; height: number };

/**
 * 「옷 조정」 이 고른 옷의 무대 위 자리. 무대 상자 안 픽셀 값이다.
 * photoWidth, photoHeight 는 트윈 그림 크기, centerX, centerY 는 옷 가운데다.
 */
export interface StageSelection {
  photoWidth: number;
  photoHeight: number;
  centerX: number;
  centerY: number;
}

/** 「옷 조정」 무대 위 옷 한 벌의 자리. 무대 상자 안 픽셀 값이고, rotation 은 가운데를 축으로 돈 각도(도)다 */
export interface StagePieceFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  rotation: number;
}

/** 무대를 「누른」 것으로 보는 손가락 이동 거리와 시간. 이보다 길면 끌기나 확대다 */
export const STAGE_TAP = { distance: 8, ms: 400 } as const;

/** 손잡이 원 지름과 회전 손잡이까지의 거리 */
const HANDLE = 20;
const ROTATE_GAP = 28;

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
  /**
   * 코디 무대와 「옷 조정」: 추천 코디와 같은 조합이어도 착장 사진 대신 옷 그림을 겹친다.
   * 옷을 눌러 빼고 바꿀 수 있어야 하는 자리다. 내 코디 썸네일처럼 보기만 하는 자리는 착장 사진을 쓴다.
   */
  layeredOnly?: boolean;
  /** 「옷 조정」 에서 고른 옷(refKey). 점선 상자와 손잡이를 그린다 */
  selected?: string;
  /** 고른 옷의 자리가 바뀔 때마다 부른다 */
  onSelection?: (selection: StageSelection) => void;
  /** 모서리 손잡이와 회전 손잡이의 끌기 */
  handles?: { corner: GestureResponderHandlers; rotate: GestureResponderHandlers };
  /** 무대에 그린 옷마다 자리가 바뀔 때 부른다(refKey). 옷이 무대에서 빠지면 null 로 부른다 */
  onPieceFrame?: (key: string, frame: StagePieceFrame | null) => void;
  /** 트윈 사람(몸 점을 감싼 상자)의 자리가 바뀔 때 부른다. 무대 상자 안 픽셀 값이다 */
  onPersonBox?: (box: PersonBox) => void;
}

/** 무대 상자 안 트윈 사람 자리(픽셀) */
export interface PersonBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 몸 점 상자 밖으로 더 잡는 몫(사진 대비). 몸 점 맨 위는 눈이라 머리 윗부분만큼 위를 더 잡는다 */
const PERSON_PAD = { x: 0.04, top: 0.08, bottom: 0.02 } as const;

/** 몸 점을 모두 감싼 상자(사진 대비 0~1). 점이 없으면 사진 전체다 */
function personBoxOf(landmarks: Landmarks): Box {
  const xs = landmarks.pose.map((point) => point[0]).filter((v): v is number => v !== undefined);
  const ys = landmarks.pose.map((point) => point[1]).filter((v): v is number => v !== undefined);
  if (xs.length === 0 || ys.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
  const left = Math.max(0, Math.min(...xs) - PERSON_PAD.x);
  const right = Math.min(1, Math.max(...xs) + PERSON_PAD.x);
  const top = Math.max(0, Math.min(...ys) - PERSON_PAD.top);
  const bottom = Math.min(1, Math.max(...ys) + PERSON_PAD.bottom);
  return { x: left, y: top, width: right - left, height: bottom - top };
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
  layeredOnly,
  selected,
  onSelection,
  handles,
  onPieceFrame,
  onPersonBox,
}: CoordiStageProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [warped, setWarped] = useState<number[][] | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => onStageConfigChange(() => setTick((value) => value + 1)), []);

  const assets = twinAssetsFor(twinKey, twinParams?.hair);
  const custom = twinParams !== undefined && !isDefaultTwinParams(twinParams);
  const photo = assets.landmarks as Landmarks;
  // 꾸민 트윈은 TwinFigure 와 같은 자리(아래 끝 맞춤)에 그린다. 사람 자리와 개발용 점은 옮긴 몸 점으로 잡는다.
  const landmarks: Landmarks = custom && warped ? { ...photo, pose: warped } : photo;
  // 옷 자리는 꾸미지 않은 사진 몸 점으로 잡은 뒤 그물과 같은 체형 변형을 건다.
  const warp = useCallback(
    (box: Box) => (twinParams ? warpBox(assets.landmarks as TwinLandmarks, twinParams, box) : box),
    [assets.landmarks, twinParams],
  );
  // 꾸민 트윈의 다리를 맞춘 옷은 트윈 그림과 같은 그물로 휘어 그린다. 그물은 그런 옷을 그릴 때 만든다.
  const warpPoints = useMemo(() => {
    if (!custom || !twinParams) return undefined;
    return (points: readonly TwinPoint[]) =>
      pointsOnMesh(twinMeshOf(assets.landmarks as TwinLandmarks, twinParams), points);
  }, [custom, assets.landmarks, twinParams]);
  const aspect = photo.image.width / photo.image.height;
  // 처음 값이면 착장 사진을 상자에 꽉 맞춘다(키 칸이 생기기 전과 같은 모습).
  // 꾸민 트윈은 TwinFigure 와 같은 키 배율 자리에 그린다.
  const figure = custom ? twinFrame(size.width, size.height, photo.image, twinParams) : null;
  const photoWidth = figure ? figure.width : Math.min(size.width, size.height * aspect);
  const photoHeight = figure ? figure.height : photoWidth / aspect;
  const left = figure ? figure.left : (size.width - photoWidth) / 2;
  const top = figure ? figure.top : (size.height - photoHeight) / 2;
  const toPx = (box: Box) => ({
    left: left + box.x * photoWidth,
    top: top + box.y * photoHeight,
    width: box.width * photoWidth,
    height: box.height * photoHeight,
  });

  const person = size.width > 0 ? toPx(personBoxOf(landmarks)) : null;
  const personKey = person
    ? [person.left, person.top, person.width, person.height].map(Math.round).join(",")
    : "";
  useEffect(() => {
    if (person && onPersonBox) onPersonBox(person);
    // person 은 렌더마다 새 객체라 반올림한 자리 값이 바뀔 때만 알린다.
  }, [personKey, onPersonBox]);

  const lookPhoto = custom || layeredOnly ? null : lookPhotoOf(twinKey, outfit);
  const pieces = lookPhoto ? [] : layered(outfit).filter((piece) => drawnOnStage(piece, catalog));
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
                landmarks={photo}
                outline={assets.legs}
                warp={custom ? warp : undefined}
                warpPoints={warpPoints}
                toPx={toPx}
                photo={{ width: photoWidth, height: photoHeight }}
                onTap={onTapPiece}
                selected={selected === item.key}
                onSelection={onSelection}
                handles={handles}
                onFrame={onPieceFrame}
              />
            );
          })}
          {person && onPersonBox ? (
            <View
              testID="coordi-stage-person"
              aria-hidden
              pointerEvents="none"
              style={[styles.abs, person]}
            />
          ) : null}
          {!thumbnail && showLandmarks() ? (
            <LandmarkOverlay landmarks={landmarks} outfit={outfit} toPx={toPx} />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/**
 * 무대 위 옷 한 벌. 그림 비율을 안 뒤에 자리를 잡아 보인다.
 * 「옷 조정」 값이 있으면 처음 자리에서 옮기고, 가운데를 축으로 키우고 돌리고, 좌우를 뒤집는다.
 */
function StagePiece({
  piece,
  item,
  landmarks,
  outline,
  warp,
  warpPoints,
  toPx,
  photo,
  onTap,
  selected,
  onSelection,
  handles,
  onFrame,
}: {
  piece: OutfitPiece;
  item: CatalogItem;
  /** 꾸미지 않은 사진 몸 점 */
  landmarks: Landmarks;
  /** 꾸미지 않은 사진에서 두 다리가 차지하는 자리 */
  outline: LegOutline;
  /** 꾸민 트윈의 체형 변형. 있으면 옷 그림을 변형한 상자에 늘려 맞춘다 */
  warp?: (box: Box) => Box;
  /** 꾸민 트윈 그물로 사진 위 점을 옮긴다. 있으면 다리를 맞춘 옷을 그 그물로 휘어 그린다 */
  warpPoints?: (points: readonly TwinPoint[]) => TwinPoint[];
  toPx: (box: Box) => { left: number; top: number; width: number; height: number };
  photo: { width: number; height: number };
  onTap?: (piece: OutfitPiece) => void;
  selected: boolean;
  onSelection?: (selection: StageSelection) => void;
  handles?: { corner: GestureResponderHandlers; rotate: GestureResponderHandlers };
  onFrame?: (key: string, frame: StagePieceFrame | null) => void;
}) {
  const uri = typeof item.image === "object" && "uri" in item.image ? item.image.uri : undefined;
  const aspect = useImageAspect(uri, item.aspect);
  // 하의와 다리 액세서리는 그림 알파로 두 다리를 트윈 다리에 맞춘다. 읽기 전에는 숨겨 자리가 튀지 않게 한다.
  const alpha = useGarmentAlpha(item.image, legFitCandidate(piece.category, piece.slot));
  const plain = garmentFrame(
    piece.category,
    piece.slot,
    landmarks,
    item,
    aspect ?? null,
    piece.wear,
  );
  // 다리 맞춤은 줄마다 폭을 재는 계산이라 「옷 조정」 으로 끄는 동안 다시 하지 않는다.
  const { category, slot } = piece;
  const legs = useMemo(
    () => garmentLegs(category, slot, landmarks, item, aspect ?? null, alpha, outline),
    [category, slot, landmarks, item, aspect, alpha, outline],
  );
  // 그물 꼭짓점은 상자와 다리 맞춤 값으로만 정해진다. 렌더마다 새 객체라 값으로 견준다.
  const boxKey = JSON.stringify(plain);
  const meshKey = useMemo(() => (legs ? boxKey + JSON.stringify(legs) : ""), [boxKey, legs]);
  const mesh = useMemo(
    () => (legs ? garmentMesh(plain, legs, warpPoints) : null),
    [meshKey, warpPoints],
  );
  // 그물로 그리는 옷은 그물을 감싼 상자가 「옷 조정」 크기와 옮기기의 기준 상자다.
  const base = mesh ? mesh.bounds : warp ? warp(plain) : plain;
  // 체형 변형이 자리를 바꿨을 때만 늘려 맞춘다. 그대로면 처음 값과 같은 그리기로 화소까지 같게 둔다.
  const stretched =
    base.x !== plain.x ||
    base.y !== plain.y ||
    base.width !== plain.width ||
    base.height !== plain.height;
  const adjust = piece.adjust ?? NO_ADJUST;
  const width = base.width * adjust.scale;
  const height = base.height * adjust.scale;
  const cx = base.x + base.width / 2 + adjust.offsetX;
  const cy = base.y + base.height / 2 + adjust.offsetY;
  const frame = toPx({ x: cx - width / 2, y: cy - height / 2, width, height });
  const rotate = { transform: [{ rotate: `${adjust.rotation}deg` }] };
  const centerX = frame.left + frame.width / 2;
  const centerY = frame.top + frame.height / 2;
  // 고른 옷의 자리가 바뀌면 가운데와 그림 크기를 알린다. 손잡이 끌기가 이 가운데를 축으로 쓴다.
  useEffect(() => {
    if (!selected || aspect === undefined) return;
    onSelection?.({ photoWidth: photo.width, photoHeight: photo.height, centerX, centerY });
  }, [selected, aspect, centerX, centerY, photo.width, photo.height, onSelection]);
  // 무대를 눌러 옷을 고를 수 있게, 그림 비율을 안 뒤의 자리를 알린다.
  const { left, top, width: frameWidth, height: frameHeight } = frame;
  useEffect(() => {
    if (!onFrame || aspect === undefined) return;
    onFrame(item.key, {
      left,
      top,
      width: frameWidth,
      height: frameHeight,
      rotation: adjust.rotation,
    });
  }, [onFrame, item.key, aspect, left, top, frameWidth, frameHeight, adjust.rotation]);
  useEffect(() => (onFrame ? () => onFrame(item.key, null) : undefined), [onFrame, item.key]);

  const corners = [
    { key: "tl", style: { left: -HANDLE / 2, top: -HANDLE / 2 } },
    { key: "tr", style: { right: -HANDLE / 2, top: -HANDLE / 2 } },
    { key: "bl", style: { left: -HANDLE / 2, bottom: -HANDLE / 2 } },
    { key: "br", style: { right: -HANDLE / 2, bottom: -HANDLE / 2 } },
  ];
  return (
    <>
      <Pressable
        testID="stage-piece"
        role={onTap ? "button" : "img"}
        aria-label={`무대의 ${item.name}`}
        disabled={!onTap}
        pointerEvents={onTap ? "auto" : "none"}
        onPress={() => onTap?.(piece)}
        style={[
          styles.abs,
          frame,
          rotate,
          (aspect === undefined || alpha === undefined) && styles.loading,
        ]}
      >
        {/* 그림 비율과 알파를 읽는 동안도 그물 옷을 그리는 동안과 같은 표시를 둔다. e2e 가 이 표시로 기다린다 */}
        {aspect === undefined || alpha === undefined ? (
          <View testID="stage-piece-loading" style={styles.abs} />
        ) : null}
        {mesh && !warpPoints ? (
          <BakedGarmentPicture
            source={item.image}
            mesh={mesh}
            meshKey={meshKey}
            box={plain}
            flipped={adjust.flipped}
          />
        ) : mesh ? (
          <GarmentMeshPicture
            source={item.image}
            mesh={mesh}
            width={frame.width}
            height={frame.height}
            flipped={adjust.flipped}
          />
        ) : (
          <GarmentPicture source={item.image} stretched={stretched} flipped={adjust.flipped} />
        )}
      </Pressable>
      {selected && aspect !== undefined ? (
        <View
          testID="adjust-selection"
          pointerEvents="box-none"
          style={[styles.abs, frame, rotate, styles.selection]}
        >
          {corners.map((corner) => (
            <View
              key={corner.key}
              testID={`adjust-corner-${corner.key}`}
              aria-label="크기 손잡이"
              style={[styles.handle, corner.style]}
              {...handles?.corner}
            />
          ))}
          <View pointerEvents="none" style={styles.rotateStem} />
          <View
            testID="adjust-rotate"
            aria-label="회전 손잡이"
            style={styles.rotateHandle}
            {...handles?.rotate}
          >
            <View style={styles.rotateMark} />
          </View>
        </View>
      ) : null}
    </>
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
  loading: { opacity: 0 },
  selection: { borderWidth: 1.5, borderStyle: "dashed", borderColor: "#fff" },
  handle: {
    position: "absolute",
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    borderWidth: 2,
    borderColor: "#B82043",
    backgroundColor: "#fff",
  },
  rotateStem: {
    position: "absolute",
    left: "50%",
    bottom: -ROTATE_GAP + HANDLE / 2,
    width: 2,
    marginLeft: -1,
    height: ROTATE_GAP - HANDLE / 2,
    backgroundColor: "#fff",
  },
  rotateHandle: {
    position: "absolute",
    left: "50%",
    bottom: -ROTATE_GAP - HANDLE / 2,
    width: HANDLE + 4,
    height: HANDLE + 4,
    marginLeft: -(HANDLE + 4) / 2,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: (HANDLE + 4) / 2,
    borderWidth: 2,
    borderColor: "#B82043",
    backgroundColor: "#fff",
  },
  rotateMark: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.75,
    borderColor: "#B82043",
    borderTopColor: "transparent",
  },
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
