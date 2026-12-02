import type { BrushStroke, Rect } from "@nuno/wardrobe";
import { memo, useRef, useState, type ComponentRef } from "react";
import {
  Image,
  Platform,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";

export type EditMode = "erase" | "restore" | "cover" | "crop" | null;

interface EditSurfaceProps {
  imageUri: string;
  /** 그림 가로 / 세로 */
  aspect: number;
  mode: EditMode;
  /** 도구를 골랐는지. 그림을 굽느라 mode 가 잠깐 비어도 닿은 동안 스크롤을 끄게 한다. 없으면 mode 로 판단한다. */
  active?: boolean;
  /** 사진 폭 대비 붓 반지름 */
  brushRadius: number;
  crop: Rect;
  onStroke: (stroke: BrushStroke) => void;
  onCropChange: (crop: Rect) => void;
  /** 이미 칠한 「붓으로 가리기」 자국. 회색으로 덮어 보인다. */
  marks?: readonly BrushStroke[];
  /**
   * 도구를 쓰는 중에 손가락이 면에 닿고 떨어질 때 알린다. 화면은 닿아 있는 동안 스크롤을 끈다.
   * 켜 두면 아이폰 스크롤이 세로 획을 가로채 획이 끊긴다.
   */
  onTouchingChange?: (touching: boolean) => void;
  /** 바탕. 지운 곳이 보이게 격자 무늬나 어두운 색을 깐다. */
  dark?: boolean;
  children?: React.ReactNode;
}

interface Point {
  x: number;
  y: number;
}

type Corner = "tl" | "tr" | "bl" | "br";
const HANDLE = 13;
const INSET = 24;
const MIN_CROP = 0.1;
/** 모서리를 잡았다고 보는 거리(픽셀) */
const GRAB = 34;

/**
 * 「배경을 지웠어요」 와 「옷만 보이도록 잘라 주세요」 의 그림 면. 붓 자국과 자르기 네모를 비율 좌표로 낸다.
 * 입력은 웹과 아이폰 모두 RN 터치(응답자)로 받는다. 좌표는 손가락의 화면 좌표(pageX, pageY)에서
 * 터치를 시작할 때 잰 면의 화면 위치를 빼서 구한다. locationX 는 손가락이 닿은 자식 뷰 기준이라 쓰지 않는다.
 */
export function EditSurface(props: EditSurfaceProps) {
  const { imageUri, aspect, mode, brushRadius, crop } = props;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [live, setLive] = useState<Point[]>([]);
  const dragging = useRef<{ kind: "stroke" } | { kind: "corner"; corner: Corner } | null>(null);
  const points = useRef<Point[]>([]);

  const onLayout = (event: LayoutChangeEvent) => setSize(event.nativeEvent.layout);
  // 그림을 면 안에 비율을 지켜 맞춘 자리(면 기준 픽셀)
  // 자르기 모서리 손잡이가 면 밖으로 잘리지 않게 사방을 INSET 만큼 띄운다.
  const frame: Rect = (() => {
    if (size.width === 0 || size.height === 0) return { x: 0, y: 0, width: 0, height: 0 };
    const room = { width: size.width - INSET * 2, height: size.height - INSET * 2 };
    const width = Math.min(room.width, room.height * aspect);
    const height = width / aspect;
    return { x: (size.width - width) / 2, y: (size.height - height) / 2, width, height };
  })();

  const cornerAt = (point: Point): Corner | null => {
    const corners: [Corner, number, number][] = [
      ["tl", crop.x, crop.y],
      ["tr", crop.x + crop.width, crop.y],
      ["bl", crop.x, crop.y + crop.height],
      ["br", crop.x + crop.width, crop.y + crop.height],
    ];
    let nearest: Corner | null = null;
    let best = GRAB;
    for (const [corner, x, y] of corners) {
      const distance = Math.hypot((point.x - x) * frame.width, (point.y - y) * frame.height);
      if (distance <= best) {
        nearest = corner;
        best = distance;
      }
    }
    return nearest;
  };

  // 끄는 모서리는 맞은편 모서리에서 MIN_CROP 안쪽으로 넘어가지 못한다. 좌표는 이미 0~1 로 묶여 있다.
  const moveCorner = (corner: Corner, point: Point): Rect => {
    const right0 = crop.x + crop.width;
    const bottom0 = crop.y + crop.height;
    const left = corner === "tl" || corner === "bl" ? Math.min(point.x, right0 - MIN_CROP) : crop.x;
    const top = corner === "tl" || corner === "tr" ? Math.min(point.y, bottom0 - MIN_CROP) : crop.y;
    const right =
      corner === "tr" || corner === "br" ? Math.max(point.x, crop.x + MIN_CROP) : right0;
    const bottom =
      corner === "bl" || corner === "br" ? Math.max(point.y, crop.y + MIN_CROP) : bottom0;
    return { x: left, y: top, width: right - left, height: bottom - top };
  };

  const surface = useRef<ComponentRef<typeof View>>(null);
  // 터치를 시작할 때 잰 면의 화면 위치. 재기 전에 온 움직임은 모았다가 잰 뒤에 처리한다.
  const origin = useRef<{ x: number; y: number } | null>(null);
  const waiting = useRef<{ pageX: number; pageY: number }[]>([]);

  /** 손가락 화면 좌표를 그림 안 비율 좌표(0~1)로 바꾼다. 그림 밖은 가장자리로 묶는다. */
  const toImagePoint = (pageX: number, pageY: number): Point | null => {
    const at = origin.current;
    if (!at || frame.width === 0 || frame.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (pageX - at.x - frame.x) / frame.width)),
      y: Math.min(1, Math.max(0, (pageY - at.y - frame.y) / frame.height)),
    };
  };

  const begin = (point: Point) => {
    if (!mode) return;
    if (mode === "crop") {
      const corner = cornerAt(point);
      dragging.current = corner ? { kind: "corner", corner } : null;
      return;
    }
    dragging.current = { kind: "stroke" };
    points.current = [point];
    setLive([point]);
  };

  const move = (point: Point) => {
    const drag = dragging.current;
    if (!drag) return;
    if (drag.kind === "corner") {
      props.onCropChange(moveCorner(drag.corner, point));
      return;
    }
    const last = points.current[points.current.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < brushRadius / 3) return;
    points.current = [...points.current, point];
    setLive(points.current);
  };

  const onGrant = (event: GestureResponderEvent) => {
    const start = { pageX: event.nativeEvent.pageX, pageY: event.nativeEvent.pageY };
    origin.current = null;
    waiting.current = [];
    surface.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
      const startPoint = toImagePoint(start.pageX, start.pageY);
      if (startPoint) begin(startPoint);
      for (const item of waiting.current) {
        const point = toImagePoint(item.pageX, item.pageY);
        if (point) move(point);
      }
      waiting.current = [];
    });
  };

  const onMove = (event: GestureResponderEvent) => {
    const { pageX, pageY } = event.nativeEvent;
    if (!origin.current) {
      waiting.current.push({ pageX, pageY });
      return;
    }
    const point = toImagePoint(pageX, pageY);
    if (point) move(point);
  };

  const onRelease = () => {
    const drag = dragging.current;
    dragging.current = null;
    if (drag?.kind === "stroke" && mode && mode !== "crop" && points.current.length > 0) {
      props.onStroke({ mode, radius: brushRadius, points: points.current });
    }
    points.current = [];
    setLive([]);
  };

  const brushPx = brushRadius * frame.width;

  return (
    <View
      ref={surface}
      testID="edit-surface"
      onLayout={onLayout}
      style={[styles.surface, props.dark ? styles.dark : styles.checker]}
      onStartShouldSetResponder={() => mode !== null}
      onMoveShouldSetResponder={() => mode !== null}
      // 문지르는 동안 스크롤 화면이 손가락을 빼앗지 못하게 한다.
      onResponderTerminationRequest={() => false}
      // 응답자보다 먼저 오는 닿기 이벤트에서 스크롤을 끈다. 스크롤이 손가락을 잡기 전에 꺼야 한다.
      onTouchStart={() => {
        if (props.active ?? mode !== null) props.onTouchingChange?.(true);
      }}
      onTouchEnd={() => props.onTouchingChange?.(false)}
      onTouchCancel={() => props.onTouchingChange?.(false)}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onRelease}
    >
      {props.dark || Platform.OS === "web" ? null : (
        <CheckerTiles width={size.width} height={size.height} />
      )}
      <Image
        source={{ uri: imageUri }}
        resizeMode="contain"
        style={[
          styles.image,
          { left: frame.x, top: frame.y, width: frame.width, height: frame.height },
        ]}
      />
      {(props.marks ?? []).flatMap((stroke, strokeIndex) =>
        stroke.points.map((point, index) => {
          const r = stroke.radius * frame.width;
          return (
            <View
              key={`mark-${strokeIndex}-${index}`}
              pointerEvents="none"
              style={[
                styles.mark,
                {
                  left: frame.x + point.x * frame.width - r,
                  top: frame.y + point.y * frame.height - r,
                  width: r * 2,
                  height: r * 2,
                  borderRadius: r,
                },
              ]}
            />
          );
        }),
      )}
      {live.map((point, index) => (
        <View
          key={index}
          pointerEvents="none"
          style={[
            styles.brush,
            mode === "restore"
              ? styles.brushRestore
              : mode === "cover"
                ? styles.mark
                : styles.brushErase,
            {
              left: frame.x + point.x * frame.width - brushPx,
              top: frame.y + point.y * frame.height - brushPx,
              width: brushPx * 2,
              height: brushPx * 2,
              borderRadius: brushPx,
            },
          ]}
        />
      ))}
      {mode === "crop" ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View
            style={[
              styles.cropBox,
              {
                left: frame.x + crop.x * frame.width,
                top: frame.y + crop.y * frame.height,
                width: crop.width * frame.width,
                height: crop.height * frame.height,
              },
            ]}
          />
          {(
            [
              [crop.x, crop.y],
              [crop.x + crop.width, crop.y],
              [crop.x, crop.y + crop.height],
              [crop.x + crop.width, crop.y + crop.height],
            ] as const
          ).map(([x, y], index) => (
            <View
              key={index}
              style={[
                styles.handle,
                {
                  left: frame.x + x * frame.width - HANDLE,
                  top: frame.y + y * frame.height - HANDLE,
                },
              ]}
            />
          ))}
        </View>
      ) : null}
      {props.children}
    </View>
  );
}

/** 격자 한 칸의 한 변. 웹 backgroundSize 24px 의 반이다 */
const TILE = 12;

/** 아이폰 격자 무늬. 진한 칸만 그린다. 붓 획마다 면이 다시 그려져도 크기가 같으면 건너뛴다 */
const CheckerTiles = memo(function CheckerTiles({
  width,
  height,
}: {
  width: number;
  height: number;
}) {
  const tiles: { x: number; y: number }[] = [];
  for (let row = 0; row * TILE < height; row += 1) {
    for (let col = (row + 1) % 2; col * TILE < width; col += 2)
      tiles.push({ x: col * TILE, y: row * TILE });
  }
  return (
    <View style={styles.tiles}>
      {tiles.map(({ x, y }) => (
        <View key={`${x}-${y}`} style={[styles.tile, { left: x, top: y }]} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  // touchAction none: 터치 기기 브라우저가 문지르기를 스크롤로 가로채 획을 끊지 않게 한다.
  surface: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 18,
    overflow: "hidden",
    touchAction: "none",
  },
  // 지운 곳이 보이도록 격자 무늬를 깐다. 웹은 CSS 그러데이션, 아이폰은 CheckerTiles 가 칸을 깐다.
  checker: {
    backgroundColor: "#F2F1EF",
    backgroundImage: "repeating-conic-gradient(#E9E7E3 0% 25%, #FAF9F7 0% 50%)",
    backgroundSize: "24px 24px",
  },
  dark: { backgroundColor: "#2B2829" },
  // 손가락이 그림에 닿아도 터치는 면이 받는다.
  image: { position: "absolute", pointerEvents: "none" },
  tiles: { ...StyleSheet.absoluteFill, backgroundColor: "#FAF9F7", pointerEvents: "none" },
  tile: { position: "absolute", width: TILE, height: TILE, backgroundColor: "#E9E7E3" },
  brush: { position: "absolute", opacity: 0.45 },
  mark: { position: "absolute", backgroundColor: "#5F5C56" },
  brushErase: { backgroundColor: "#B42318" },
  brushRestore: { backgroundColor: "#3D7BF5" },
  cropBox: {
    position: "absolute",
    borderWidth: 2,
    borderColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 0,
    boxShadow: "0 0 0 2000px rgba(0,0,0,0.38)",
  },
  handle: {
    position: "absolute",
    boxShadow: "0 1px 4px rgba(0,0,0,0.35)",
    width: HANDLE * 2,
    height: HANDLE * 2,
    borderRadius: HANDLE,
    backgroundColor: "#fff",
  },
});
