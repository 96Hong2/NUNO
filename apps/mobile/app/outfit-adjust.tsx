import {
  adjustPiece,
  ADJUST_ROTATION,
  ADJUST_SCALE,
  chooseWearStyle,
  layerEnds,
  layered,
  moveLayer,
  NO_ADJUST,
  refKey,
  resetPiece,
  sameArrangement,
  shownWearStyle,
  wearStylesFor,
  type LayerMove,
  type Outfit,
  type OutfitPiece,
  type PieceAdjust,
} from "@nuno/outfit";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { changeOutfit, loadCoordi } from "../src/composition/outfit";
import { loadClosetImages } from "../src/composition/wardrobe";
import { buildCatalog, type CatalogItem } from "../src/ui/coordi-catalog";
import {
  CoordiStage,
  STAGE_TAP,
  type StagePieceFrame,
  type StageSelection,
} from "../src/ui/coordi-stage";
import { OverlayHeader } from "../src/ui/overlay-screen";
import { pressedState } from "../src/ui/pressed-state";
import { drawnOnStage } from "../src/ui/stage-config";
import { COLOR, SIZE, SPACE, TEXT } from "../src/ui/theme";
import { FIXED_BOX_FONT_SCALE } from "../src/ui/font-scale";
import { Text } from "../src/ui/text";
import { useLeaveGuard } from "../src/ui/use-leave-guard";

const INK = COLOR.ink;
/** 쓸 수 없는 겹침 버튼 글자와 아이콘(시안 02 의 흐린 회색) */
const MUTED = "#BDB9B5";
const BRAND = COLOR.brand;
const CANVAS = COLOR.canvas;
const NEUTRAL = COLOR.neutral;
const LINE = COLOR.line;

const FIRST_PICK = ["outer", "top", "bottom"] as const;

interface Loaded {
  twinKey: PresetTwinKey;
  outfit: Outfit;
  twinParams: TwinParams;
  catalog: ReadonlyMap<string, CatalogItem>;
}

const adjustOf = (piece: OutfitPiece | undefined): PieceAdjust => piece?.adjust ?? NO_ADJUST;

/** 옷 자리(돌린 상자) 안에 무대 위 점이 드는지. 점을 상자 가운데 기준으로 되돌려 잰다 */
function contains(frame: StagePieceFrame, x: number, y: number): boolean {
  const dx = x - (frame.left + frame.width / 2);
  const dy = y - (frame.top + frame.height / 2);
  const turn = (-frame.rotation * Math.PI) / 180;
  const localX = dx * Math.cos(turn) - dy * Math.sin(turn);
  const localY = dx * Math.sin(turn) + dy * Math.cos(turn);
  return Math.abs(localX) <= frame.width / 2 && Math.abs(localY) <= frame.height / 2;
}

/**
 * 「옷 조정」: 코디 무대의 「조정하기」 가 연다. 입은 옷을 하나 골라 자리, 크기, 각도, 좌우, 겹침 순서를 바꾼다.
 * 가방과 아이웨어는 「착용 방식」 도 고른다.
 * 「완료」 를 누를 때만 지금 코디에 쓰고, 「취소」 는 아무것도 쓰지 않고 닫는다.
 * 조정한 것이 있는데 화면 왼쪽 끝을 밀면 닫기 전에 묻는다.
 */
export default function OutfitAdjustScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Outfit>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [frame, setFrame] = useState<StageSelection | null>(null);
  const leaving = useRef(false);
  const stageRef = useRef<ComponentRef<typeof View>>(null);
  const stageOrigin = useRef({ x: 0, y: 0 });
  const measureStage = () =>
    stageRef.current?.measureInWindow((x, y) => {
      stageOrigin.current = { x, y };
    });

  useEffect(() => {
    void Promise.all([loadCoordi(), loadClosetImages("mine")]).then(([state, garments]) => {
      const catalog = new Map(buildCatalog(garments).map((item) => [item.key, item]));
      setLoaded({
        twinKey: state.twinKey as PresetTwinKey,
        outfit: state.outfit,
        twinParams: state.twinParams,
        catalog,
      });
      setDraft(state.outfit);
    });
  }, []);

  // 무대에 그리는 옷만 고를 수 있다. 목록은 맨 앞(위) 옷부터다.
  const pieces = useMemo(
    () =>
      layered(draft)
        .filter((piece) => loaded !== null && drawnOnStage(piece, loaded.catalog))
        .reverse(),
    [draft, loaded],
  );
  // 처음에는 아우터, 상의, 하의 순으로 큰 옷을 고른다.
  const current =
    pieces.find((piece) => refKey(piece.ref) === selected) ??
    FIRST_PICK.map((category) => pieces.find((piece) => piece.category === category)).find(
      Boolean,
    ) ??
    pieces[0];
  const currentKey = current ? refKey(current.ref) : null;
  const adjust = adjustOf(current);
  const wearChips = current ? wearStylesFor(current.slot) : [];
  const wearShown = current ? shownWearStyle(current) : null;

  // 무대에 그린 옷마다의 자리. 무대를 누르면 맨 위 옷부터 누른 자리가 드는 옷을 고른다.
  const pieceFrames = useRef(new Map<string, StagePieceFrame>());
  const onPieceFrame = useMemo(
    () => (key: string, next: StagePieceFrame | null) => {
      if (next) pieceFrames.current.set(key, next);
      else pieceFrames.current.delete(key);
    },
    [],
  );
  const pieceAt = (x: number, y: number) =>
    pieces.find((piece) => {
      const box = pieceFrames.current.get(refKey(piece.ref));
      return box !== undefined && contains(box, x, y);
    });

  const latest = useRef({ current, adjust, frame, pieceAt });
  latest.current = { current, adjust, frame, pieceAt };
  const update = (next: PieceAdjust) => {
    const piece = latest.current.current;
    if (piece) setDraft((outfit) => adjustPiece(outfit, piece.ref, next));
  };
  const updateRef = useRef(update);
  updateRef.current = update;

  // 무대: 한 손가락으로 끌면 옮기고, 두 손가락으로 벌리고 돌리면 크기와 각도가 바뀐다.
  // 한 손가락으로 짧게 누르고 떼면 누른 자리의 옷을 고른다.
  const gesture = useRef({ start: NO_ADJUST, distance: 0, angle: 0, fingers: 0, dx: 0, dy: 0 });
  const press = useRef({ at: 0, start: NO_ADJUST, multi: false });
  const stagePan = useMemo(() => {
    const two = (event: GestureResponderEvent) => {
      const [a, b] = event.nativeEvent.touches;
      if (!a || !b) return null;
      return {
        distance: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
        angle: (Math.atan2(b.pageY - a.pageY, b.pageX - a.pageX) * 180) / Math.PI,
      };
    };
    const begin = (event: GestureResponderEvent, dx: number, dy: number) => {
      const pair = two(event);
      gesture.current = {
        start: latest.current.adjust,
        distance: pair?.distance ?? 0,
        angle: pair?.angle ?? 0,
        fingers: event.nativeEvent.touches.length,
        dx,
        dy,
      };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.current !== undefined,
      onMoveShouldSetPanResponder: () => latest.current.current !== undefined,
      onPanResponderGrant: (event) => {
        begin(event, 0, 0);
        measureStage();
        press.current = {
          at: Date.now(),
          start: latest.current.adjust,
          multi: event.nativeEvent.touches.length > 1,
        };
      },
      onPanResponderMove: (event, g) => {
        if (event.nativeEvent.touches.length > 1) press.current.multi = true;
        const box = latest.current.frame;
        if (!box) return;
        // 손가락 수가 바뀌면 그 자리를 새 기준으로 삼는다.
        if (event.nativeEvent.touches.length !== gesture.current.fingers) begin(event, g.dx, g.dy);
        const { start } = gesture.current;
        const pair = two(event);
        if (pair && gesture.current.distance > 0) {
          updateRef.current({
            ...start,
            scale: (start.scale * pair.distance) / gesture.current.distance,
            rotation: start.rotation + pair.angle - gesture.current.angle,
          });
          return;
        }
        updateRef.current({
          ...start,
          offsetX: start.offsetX + (g.dx - gesture.current.dx) / box.photoWidth,
          offsetY: start.offsetY + (g.dy - gesture.current.dy) / box.photoHeight,
        });
      },
      onPanResponderRelease: (_, g) => {
        const { at, start, multi } = press.current;
        if (multi || Date.now() - at > STAGE_TAP.ms || Math.hypot(g.dx, g.dy) > STAGE_TAP.distance)
          return;
        const hit = latest.current.pieceAt(
          g.x0 - stageOrigin.current.x,
          g.y0 - stageOrigin.current.y,
        );
        // 누르기로 본 손가락이 조금 끌어 놓은 옷은 누른 자리와 상관없이 누르기 전 자리로 돌려 놓는다.
        if (g.dx !== 0 || g.dy !== 0) updateRef.current(start);
        const now = latest.current.current;
        if (!hit || !now || refKey(hit.ref) === refKey(now.ref)) return;
        setSelected(refKey(hit.ref));
      },
    });
  }, []);

  // 모서리 손잡이: 상자 가운데에서 멀어지면 커지고 가까워지면 작아진다.
  // 회전 손잡이: 상자 가운데를 축으로 돈 각도만큼 옷이 돈다.
  const handlePan = useMemo(() => {
    const anchor = { cx: 0, cy: 0, start: NO_ADJUST, distance: 1, angle: 0 };
    const make = (kind: "corner" | "rotate") =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_, g) => {
          const box = latest.current.frame;
          if (!box) return;
          // 무대의 화면 위 자리에 무대 안 상자 가운데를 더해 화면 위 가운데를 구한다.
          anchor.cx = stageOrigin.current.x + box.centerX;
          anchor.cy = stageOrigin.current.y + box.centerY;
          anchor.start = latest.current.adjust;
          anchor.distance = Math.max(1, Math.hypot(g.x0 - anchor.cx, g.y0 - anchor.cy));
          anchor.angle = Math.atan2(g.y0 - anchor.cy, g.x0 - anchor.cx);
        },
        onPanResponderMove: (_, g) => {
          const dx = g.moveX - anchor.cx;
          const dy = g.moveY - anchor.cy;
          if (kind === "corner") {
            updateRef.current({
              ...anchor.start,
              scale: (anchor.start.scale * Math.hypot(dx, dy)) / anchor.distance,
            });
          } else {
            const turned = ((Math.atan2(dy, dx) - anchor.angle) * 180) / Math.PI;
            updateRef.current({ ...anchor.start, rotation: anchor.start.rotation + turned });
          }
        },
      });
    return { corner: make("corner"), rotate: make("rotate") };
  }, []);

  const changed = loaded !== null && !sameArrangement(loaded.outfit, draft);
  const { leaveNow, sheet: leaveSheet } = useLeaveGuard({
    dirty: changed,
    body: "조정한 내용은 사라져요",
    stay: "계속 조정",
  });

  if (!loaded) return <View style={styles.screen} />;
  // 겹침 순서는 무대에 그리는 옷만으로 센다.
  const drawn = (piece: OutfitPiece) => drawnOnStage(piece, loaded.catalog);
  const ends = current ? layerEnds(draft, current.ref, drawn) : { front: true, back: true };
  const move = (where: LayerMove) => {
    if (current) setDraft((outfit) => moveLayer(outfit, current.ref, where, drawn));
  };
  // 「완료」, 「취소」 를 이어 눌러도 한 번만 닫는다. 두 번 닫으면 코디 무대까지 닫힌다.
  const leave = (save: boolean) => {
    if (leaving.current) return;
    leaving.current = true;
    void (
      save && changed
        ? changeOutfit(draft, { on: loaded.twinKey, twinKey: loaded.twinKey })
        : Promise.resolve(null)
    ).then(() => leaveNow(() => router.back()));
  };

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title="옷 조정"
        left={
          <Pressable role="button" onPress={() => leave(false)} style={styles.headerButton}>
            <Text style={styles.cancel}>취소</Text>
          </Pressable>
        }
        right={
          <Pressable
            role="button"
            onPress={() => leave(true)}
            style={[styles.headerButton, styles.right]}
          >
            <Text style={styles.done}>완료</Text>
          </Pressable>
        }
      />
      <View style={styles.headerLine} />

      <View
        ref={stageRef}
        testID="adjust-stage"
        onLayout={measureStage}
        style={styles.stage}
        {...stagePan.panHandlers}
      >
        <CoordiStage
          twinKey={loaded.twinKey}
          outfit={draft}
          catalog={loaded.catalog}
          twinParams={loaded.twinParams}
          layeredOnly
          selected={currentKey ?? undefined}
          onSelection={setFrame}
          handles={{ corner: handlePan.corner.panHandlers, rotate: handlePan.rotate.panHandlers }}
          onPieceFrame={onPieceFrame}
        />
      </View>

      <View style={[styles.panel, { paddingBottom: insets.bottom + 8 }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.listScroll}
          contentContainerStyle={styles.list}
        >
          <View role="radiogroup" aria-label="입은 옷" style={styles.listRow}>
            {pieces.map((piece) => {
              const key = refKey(piece.ref);
              const item = loaded.catalog.get(key);
              const on = key === currentKey;
              return (
                <Pressable
                  key={key}
                  role="radio"
                  aria-checked={on}
                  aria-label={item?.name ?? ""}
                  onPress={() => setSelected(key)}
                  style={[styles.thumb, on && styles.thumbOn]}
                >
                  {item ? (
                    <Image source={item.thumb} resizeMode="contain" style={styles.thumbImage} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <AdjustSlider
          label="크기"
          value={Math.round(adjust.scale * 100)}
          min={ADJUST_SCALE.min * 100}
          max={ADJUST_SCALE.max * 100}
          center={100}
          unit="%"
          disabled={!current}
          onChange={(value) => update({ ...adjust, scale: value / 100 })}
        />
        <AdjustSlider
          label="각도"
          value={Math.round(adjust.rotation)}
          min={ADJUST_ROTATION.min}
          max={ADJUST_ROTATION.max}
          center={0}
          unit="°"
          disabled={!current}
          onChange={(value) => update({ ...adjust, rotation: value })}
        />

        <View style={styles.tools}>
          <ToolButton
            label="좌우 반전"
            icon="flip"
            disabled={!current}
            onPress={() => update({ ...adjust, flipped: !adjust.flipped })}
          />
          <ToolButton
            label="맨 앞으로"
            icon="front"
            disabled={ends.front}
            onPress={() => move("front")}
          />
          <ToolButton
            label="앞으로"
            icon="forward"
            disabled={ends.front}
            onPress={() => move("forward")}
          />
          <ToolButton
            label="뒤로"
            icon="backward"
            disabled={ends.back}
            onPress={() => move("backward")}
          />
          <ToolButton
            label="맨 뒤로"
            icon="back"
            disabled={ends.back}
            onPress={() => move("back")}
          />
        </View>
        {/* 맨 아래 줄은 높이가 늘 같다. 칩이 생기고 사라져도 무대 크기가 바뀌지 않는다. */}
        <View style={styles.bottomRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.wearScroll}
            contentContainerStyle={styles.wearList}
          >
            {current && wearChips.length > 0 ? (
              <View role="group" aria-label="착용 방식" style={styles.wearRow}>
                {wearChips.map((style) => {
                  const on = wearShown === style.key;
                  return (
                    <Pressable
                      key={style.key}
                      role="button"
                      {...pressedState(on)}
                      hitSlop={{ top: 4, bottom: 4 }}
                      onPress={() =>
                        setDraft((outfit) => chooseWearStyle(outfit, current.ref, style.key))
                      }
                      style={StyleSheet.flatten([styles.wearChip, on && styles.wearChipOn])}
                    >
                      <Text style={[styles.wearLabel, on && styles.wearLabelOn]}>
                        {style.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>
          <Pressable
            role="button"
            disabled={!current}
            onPress={() => current && setDraft((outfit) => resetPiece(outfit, current.ref, drawn))}
            style={styles.reset}
          >
            <ResetIcon />
            <Text style={styles.resetLabel}>초기화</Text>
          </Pressable>
        </View>
      </View>
      {leaveSheet}
    </View>
  );
}

const THUMB = 28;

/** 「크기」, 「각도」 막대. 왼쪽에 이름, 오른쪽에 지금 값. 손잡이를 끌거나 막대를 누르면 바뀐다 */
function AdjustSlider({
  label,
  value,
  min,
  max,
  center,
  unit,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  center: number;
  unit: string;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [width, setWidth] = useState(0);
  const latest = useRef({ width, min, max, center, onChange, disabled });
  latest.current = { width, min, max, center, onChange, disabled };
  const responder = useMemo(() => {
    const valueAt = (x: number) => {
      const { width: track, min: low, max: high, center: mid } = latest.current;
      const span = Math.max(1, track - THUMB);
      const ratio = Math.min(1, Math.max(0, (x - THUMB / 2) / span));
      return Math.round(
        ratio < 0.5
          ? low + (ratio / 0.5) * (mid - low)
          : mid + ((ratio - 0.5) / 0.5) * (high - mid),
      );
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !latest.current.disabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => latest.current.onChange(valueAt(event.nativeEvent.locationX)),
      onPanResponderMove: (event) => latest.current.onChange(valueAt(event.nativeEvent.locationX)),
    });
  }, []);
  // 가운데 값(처음 모습)이 막대 가운데에 오도록 양쪽을 따로 나눈다.
  const ratio =
    value < center
      ? ((value - min) / (center - min)) * 0.5
      : 0.5 + ((value - center) / (max - center)) * 0.5;
  const thumbLeft = ratio * Math.max(0, width - THUMB);
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  const step = (delta: number) => onChange(Math.min(max, Math.max(min, value + delta)));
  return (
    <View style={styles.sliderRow}>
      <Text maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE} style={styles.sliderLabel}>
        {label}
      </Text>
      <View
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value}${unit}`}
        aria-disabled={disabled}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) =>
          step(event.nativeEvent.actionName === "increment" ? 1 : -1)
        }
        focusable
        onLayout={onLayout}
        style={styles.track}
        {...responder.panHandlers}
        // 웹 키보드: 좌우 화살표로 한 칸씩, Home 은 가운데 값(처음 모습)으로 민다.
        {...({
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home")
              event.preventDefault();
            if (event.key === "ArrowRight") step(1);
            else if (event.key === "ArrowLeft") step(-1);
            else if (event.key === "Home") onChange(center);
          },
        } as object)}
      >
        <View pointerEvents="none" style={styles.trackLine} />
        <View pointerEvents="none" style={[styles.sliderThumb, { left: thumbLeft }]} />
      </View>
      <Text maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE} style={styles.sliderValue}>
        {`${value}${unit}`}
      </Text>
    </View>
  );
}

type ToolIcon = "flip" | "front" | "forward" | "backward" | "back";

function ToolButton({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string;
  icon: ToolIcon;
  disabled: boolean;
  onPress: () => void;
}) {
  const color = disabled ? MUTED : INK;
  return (
    <Pressable
      role="button"
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={styles.tool}
    >
      <View aria-hidden style={styles.toolIcon}>
        {icon === "flip" ? (
          <>
            <View style={[styles.flipLine, { backgroundColor: color }]} />
            <View style={[styles.flipLeft, { borderColor: color }]} />
            <View style={[styles.flipRight, { borderColor: color }]} />
          </>
        ) : (
          <>
            {icon === "front" || icon === "back" ? (
              <View
                style={[
                  styles.arrowBar,
                  icon === "front" ? { top: 3 } : { bottom: 3 },
                  { backgroundColor: color },
                ]}
              />
            ) : null}
            <View
              style={[
                styles.arrowStem,
                icon === "front" || icon === "forward" ? { top: 7 } : { top: 3 },
                { backgroundColor: color },
              ]}
            />
            <View
              style={[
                styles.arrowHead,
                icon === "front" || icon === "forward" ? styles.arrowUp : styles.arrowDown,
                { borderColor: color },
              ]}
            />
          </>
        )}
      </View>
      <Text style={[styles.toolLabel, { color: disabled ? MUTED : INK }]}>{label}</Text>
    </Pressable>
  );
}

/** 「초기화」 의 왼쪽으로 도는 화살표 */
function ResetIcon() {
  return (
    <View aria-hidden style={styles.resetIcon}>
      <View style={styles.resetArc} />
      <View style={styles.resetHead} />
    </View>
  );
}

// 크기는 개선 시안 v3 옷 조정(02_adjust, 402x874)을 따른다.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CANVAS },
  headerLine: { height: 1, backgroundColor: COLOR.line },
  headerButton: {
    minWidth: SIZE.hit,
    height: SIZE.header,
    justifyContent: "center",
    paddingHorizontal: SPACE.s12,
  },
  right: { alignItems: "flex-end" },
  cancel: { ...TEXT.button, fontWeight: "500", color: COLOR.ink },
  done: { ...TEXT.button, fontWeight: "700", color: COLOR.brand },
  stage: { flex: 1, overflow: "hidden" },
  panel: { backgroundColor: CANVAS, paddingTop: 10 },
  listScroll: { flexGrow: 0, flexShrink: 0 },
  list: { paddingHorizontal: 16 },
  listRow: { flexDirection: "row", gap: 12 },
  thumb: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 28,
    backgroundColor: NEUTRAL,
    overflow: "hidden",
  },
  thumbOn: { borderWidth: 2, borderColor: BRAND, backgroundColor: "#fff" },
  thumbImage: { width: 44, height: 44 },
  sliderRow: {
    height: 44,
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  sliderLabel: { width: 32, fontSize: 15, lineHeight: 20, fontWeight: "500", color: INK },
  track: { flex: 1, height: 44, justifyContent: "center" },
  trackLine: { height: 4, borderRadius: 2, backgroundColor: LINE },
  sliderThumb: {
    position: "absolute",
    top: (44 - THUMB) / 2,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: "#fff",
    boxShadow: "0px 1px 4px rgba(23,21,23,0.25)",
  },
  sliderValue: {
    width: 48,
    textAlign: "right",
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "500",
    color: INK,
  },
  tools: { flexDirection: "row", marginTop: 8, paddingHorizontal: 8 },
  tool: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", gap: 2 },
  toolIcon: { width: 22, height: 22 },
  toolLabel: { fontSize: 13, lineHeight: 18, fontWeight: "500" },
  flipLine: { position: "absolute", left: 10.1, top: 1, width: 1.75, height: 20 },
  flipLeft: {
    position: "absolute",
    left: 2,
    top: 5,
    width: 6,
    height: 12,
    borderTopWidth: 1.75,
    borderBottomWidth: 1.75,
    borderLeftWidth: 1.75,
  },
  flipRight: {
    position: "absolute",
    right: 2,
    top: 5,
    width: 6,
    height: 12,
    borderTopWidth: 1.75,
    borderBottomWidth: 1.75,
    borderRightWidth: 1.75,
  },
  arrowBar: { position: "absolute", left: 3, right: 3, height: 1.75, borderRadius: 1 },
  arrowStem: { position: "absolute", left: 10.1, width: 1.75, height: 12, borderRadius: 1 },
  arrowHead: {
    position: "absolute",
    left: 6.5,
    width: 9,
    height: 9,
    borderTopWidth: 1.75,
    borderLeftWidth: 1.75,
  },
  arrowUp: { top: 7, transform: [{ rotate: "45deg" }] },
  arrowDown: { top: 6, transform: [{ rotate: "225deg" }] },
  bottomRow: { height: 44, flexDirection: "row", alignItems: "center" },
  wearScroll: { flex: 1 },
  wearList: { paddingLeft: 16, paddingRight: 4, alignItems: "center" },
  wearRow: { flexDirection: "row", gap: 6 },
  wearChip: {
    height: 32,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: NEUTRAL,
  },
  wearChipOn: { backgroundColor: INK },
  wearLabel: { fontSize: 13, fontWeight: "500", color: INK },
  wearLabelOn: { color: "#fff", fontWeight: "600" },
  reset: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
  },
  resetLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600", color: INK },
  resetIcon: { width: 18, height: 18 },
  resetArc: {
    position: "absolute",
    left: 2,
    top: 2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.75,
    borderColor: INK,
    borderTopColor: "transparent",
  },
  resetHead: {
    position: "absolute",
    left: 1,
    top: 1,
    width: 5,
    height: 5,
    borderTopWidth: 1.75,
    borderLeftWidth: 1.75,
    borderColor: INK,
  },
});
