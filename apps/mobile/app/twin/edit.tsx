import {
  chooseTwinPick,
  DEFAULT_TWIN_PARAMS,
  isPresetTwinKey,
  pickTwinItems,
  PRESET_TWINS,
  presetTwin,
  resetTwinItems,
  sameTwinParams,
  TWIN_EDIT_PARTS,
  twinEditPart,
  twinHairOf,
  twinParamValue,
  type PresetTwinKey,
  type TwinEditPartKey,
  type TwinHair,
  type TwinLandmarks,
  type TwinMakeup,
  type TwinParams,
  type TwinPickItem,
} from "@nuno/twin";
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  usePreventRemove,
  useRouter,
} from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadCurrentTwin, loadTwinParams, saveTwinLook } from "../../src/composition/twin";
import { useAppToast, useToastFloor } from "../../src/ui/app-toast";
import { CompareIcon, UndoIcon, ZoomInIcon, ZoomOutIcon } from "../../src/ui/line-icon";
import { OverlayHeader } from "../../src/ui/overlay-screen";
import { OverlaySheet } from "../../src/ui/overlay-sheet";
import { hasTwinHair, twinAssetsFor } from "../../src/ui/twin-assets";
import { holdTwinEditDraft, releaseTwinEditDraft } from "../../src/ui/twin-edit-draft";
import { TwinFigure } from "../../src/ui/twin-figure";
import { twinFrame } from "../../src/ui/twin-figure-frame";
import {
  clampStagePan,
  faceStageView,
  followStageFrame,
  STAGE_ZOOM,
  stepStageZoom,
  twinStageBounds,
  WHOLE_BODY,
  zoomStageTo,
  type StageView,
} from "../../src/ui/twin-stage-zoom";
import { TwinStyleThumb } from "../../src/ui/twin-style-thumb";
import { ValueSlider } from "../../src/ui/value-slider";
import { TwinFace } from "../../src/ui/twin-face";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const CARD = "#F6F5F3";
const ACCENT = "#B8233F";

// 아래 탭은 꾸미기 부위 목록 순서다. 「체형」 은 체형 편집 화면을 연다.
type EditTab = Exclude<TwinEditPartKey, "body">;

/** 이 화면이 고치는 항목. 「체형」 항목은 체형 편집이 맡는다 */
const EDIT_ITEMS = TWIN_EDIT_PARTS.filter((part) => part.key !== "body").flatMap(
  (part) => part.items,
);

/** 알림 띠를 아래 막대와 탭 줄 위로 띄운다 */
const TOAST_BOTTOM = 196;

/** 고르면 얼굴을 크게 맞추는 탭. 나머지 탭은 전신으로 돌아온다 */
const FACE_TABS: readonly EditTab[] = ["face", "eyes", "nose", "mouth", "makeup"];

const isEditTab = (value: unknown): value is EditTab =>
  TWIN_EDIT_PARTS.some((part) => part.key !== "body" && part.key === value);

interface Loaded {
  twinKey: PresetTwinKey;
  saved: TwinParams;
}

/**
 * 「트윈 꾸미기」. 「얼굴형」, 「눈」, 「코」, 「입」 탭의 항목 막대로 트윈 얼굴을 부위마다 다듬는다.
 * 「헤어」, 「메이크업」 은 샘플 썸네일 하나를 고른다.
 * 「저장」 은 막대 값을 그 트윈의 새 판으로 적는다. 저장하지 않고 나가면 먼저 묻는다.
 * 「기본 모습」 은 지금 트윈만 고를 수 있고, 다른 기본 모습을 누르면 바꿀 수 없다고 알린다.
 */
export default function TwinEditScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const { tab: tabParam, twin: twinParam } = useLocalSearchParams<{
    tab?: string;
    twin?: string;
  }>();
  const [tab, setTab] = useState<EditTab>(isEditTab(tabParam) ? tabParam : "face");
  // 부위마다 고른 항목 칸 번호. 항목이 둘 이상인 부위만 칩으로 고른다.
  const [itemIndex, setItemIndex] = useState<Partial<Record<EditTab, number>>>({});
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<TwinParams>(DEFAULT_TWIN_PARAMS);
  const [history, setHistory] = useState<TwinParams[]>([]);
  const [comparing, setComparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // 알림 띠는 아래 썸네일 목록과 탭 위로 띄운다. 높이는 그려진 뒤에 잰다.
  const [panelHeight, setPanelHeight] = useState(TOAST_BOTTOM);
  useToastFloor(panelHeight + 12);
  const pendingLeave = useRef<(() => void) | null>(null);
  // 무대 확대 배율과 옮김. 그림 층에만 걸고 무대 단추는 그대로 둔다.
  const [view, setView] = useState<StageView>(WHOLE_BODY);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  // 화면에 돌아올 때마다 저장한 값을 다시 읽는다. 「체형」 탭이 연 체형 편집에서 저장한 체형 칸을
  // 그림, 「되돌리기」 목록에 반영하고, 아직 저장하지 않은 얼굴 막대 값은 그대로 둔다.
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        // 꾸밀 트윈은 라우트 값 twin 이다. 없으면 대표 트윈을 꾸민다.
        const twinKey =
          twinParam && isPresetTwinKey(twinParam) ? twinParam : await loadCurrentTwin();
        const saved = await loadTwinParams(twinKey);
        if (!live) return;
        const keepFace = (item: TwinParams): TwinParams => ({
          ...saved,
          ...pickTwinItems(item, EDIT_ITEMS),
        });
        // 갱신 함수는 나중에 돌므로 처음 여는 것인지를 미리 읽어 둔다.
        const first = !opened.current;
        opened.current = true;
        setLoaded({ twinKey, saved });
        setDraft((current) => (first ? saved : keepFace(current)));
        setHistory((items) => items.map(keepFace));
      })();
      return () => {
        live = false;
      };
    }, [twinParam]),
  );

  // 체형 편집이 꾸미던 모습으로 시작하도록 저장하지 않은 값을 화면 사이에 붙들어 둔다.
  const twinKey = loaded?.twinKey;
  useEffect(() => {
    if (twinKey) holdTwinEditDraft(twinKey, draft);
  }, [twinKey, draft]);
  useEffect(() => (twinKey ? () => releaseTwinEditDraft(twinKey) : undefined), [twinKey]);

  const dirty = loaded !== null && !sameTwinParams(loaded.saved, draft);
  const allowLeave = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    pendingLeave.current = repeat;
    setLeaveOpen(true);
  });

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/twin"));
  const leave = () => {
    const go = pendingLeave.current ?? back;
    pendingLeave.current = null;
    setLeaveOpen(false);
    setLeaving(true);
    allowLeave();
    go();
  };

  // 바꾸기 전 값을 「되돌리기」 목록에 쌓는다. 막대는 한 번 밀 때 값이 처음 바뀌기 직전에 한 번만 쌓는다.
  const remember = () => setHistory((items) => [...items, draft]);
  const change = (patch: Partial<TwinParams>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((items) => items.slice(0, -1));
    setDraft(previous);
  };
  const choose = (key: TwinPickItem["key"], value: string | null) => {
    if (!loaded) return;
    const next = chooseTwinPick(loaded.twinKey, draft, key, value);
    if (sameTwinParams(next, draft)) return;
    remember();
    setDraft(next);
  };
  const resetFace = () => {
    const reset = resetTwinItems(draft, EDIT_ITEMS);
    if (sameTwinParams(reset, draft)) return;
    remember();
    setDraft(reset);
  };

  const save = async () => {
    if (!loaded || saving) return;
    if (!dirty) {
      toast.show("바뀐 것이 없어요", undefined, { bottom: TOAST_BOTTOM });
      return;
    }
    setSaving(true);
    try {
      await saveTwinLook(loaded.twinKey, pickTwinItems(draft, EDIT_ITEMS));
      // 저장한 모습이 새 「처음 모습」 이다. 저장한 칸만 바꾸고 체형 칸은 읽어 둔 저장 값을 둔다.
      setLoaded({ ...loaded, saved: { ...loaded.saved, ...pickTwinItems(draft, EDIT_ITEMS) } });
      setHistory([]);
      toast.show("트윈을 저장했어요", undefined, { bottom: TOAST_BOTTOM });
    } catch {
      toast.show("저장하지 못했어요. 잠시 후 다시 시도해 주세요", undefined, {
        bottom: TOAST_BOTTOM,
      });
    } finally {
      setSaving(false);
    }
  };

  const pickTab = (key: TwinEditPartKey) => {
    if (key === "body") {
      if (loaded) router.push({ pathname: "/twin/body", params: { twin: loaded.twinKey } });
    } else setTab(key);
  };

  const twin = loaded ? presetTwin(loaded.twinKey) : null;
  const siblings = twin ? PRESET_TWINS.filter((item) => item.kind === twin.kind) : [];
  // 그림에 넘기는 값은 같은 객체를 유지한다(렌더마다 새 값이면 그림이 다시 그려진다).
  // 「처음과 비교」 의 처음 모습은 마지막으로 저장한 트윈이다.
  const shown = useMemo(
    () => (comparing && loaded ? loaded.saved : draft),
    [comparing, loaded, draft],
  );
  // 「처음과 비교」 를 누르는 동안에도 꾸미는 중인 헤어와 메이크업 그림을 붙들어 둔다.
  const hold = useMemo(
    () => ({ hair: draft.hair, makeup: draft.makeup }),
    [draft.hair, draft.makeup],
  );
  // 무대 안 트윈 그림 자리. 트윈 그림이 쓰는 계산과 같아 옮김 한계와 얼굴 맞추기가 그림과 맞는다.
  const landmarks = loaded
    ? (twinAssetsFor(loaded.twinKey, shown.hair).landmarks as TwinLandmarks)
    : null;
  const frame = useMemo(
    () =>
      landmarks
        ? twinFrame(stageSize.width, stageSize.height, landmarks.image, {
            heightCm: shown.heightCm,
            stretchY: shown.stretchY,
          })
        : null,
    [landmarks, stageSize.width, stageSize.height, shown.heightCm, shown.stretchY],
  );
  const bounds = useMemo(
    () => (frame && landmarks ? twinStageBounds(frame, landmarks) : null),
    [frame, landmarks],
  );
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const viewRef = useRef(view);
  viewRef.current = view;

  // 키나 「위아래」 가 바뀌어 그림 자리가 달라지면(체형 편집에서 저장, 「처음과 비교」), 무대 가운데에 있던
  // 자리를 그대로 두고 옮김을 새 자리에 맞춰 다시 묶는다. 무대 크기가 바뀐 경우는 아래 맞추기가 맡는다.
  const lastFrame = useRef(frame);
  useLayoutEffect(() => {
    const previous = lastFrame.current;
    lastFrame.current = frame;
    if (!previous || !frame || !bounds) return;
    if (previous.boxWidth !== frame.boxWidth || previous.boxHeight !== frame.boxHeight) return;
    if (
      previous.left === frame.left &&
      previous.top === frame.top &&
      previous.width === frame.width &&
      previous.height === frame.height
    ) {
      return;
    }
    setView((current) => followStageFrame(current, previous, frame, bounds));
  }, [frame, bounds]);

  // 「얼굴형」, 「눈」, 「메이크업」 을 고르면 얼굴을 크게 맞추고, 다른 탭은 전신으로 돌아온다.
  // 탭을 바꾸거나 무대 크기가 바뀔 때만 맞추고, 헤어를 바꿔도 손으로 옮긴 자리는 그대로 둔다.
  // 얼굴 자리는 트윈 기본 사진의 얼굴 점으로 잡아, 고른 헤어와 상관없이 탭마다 같은 자리로 맞춘다.
  const faceTab = FACE_TABS.includes(tab);
  const measured = frame !== null && stageSize.width > 0 && stageSize.height > 0;
  useEffect(() => {
    const current = frameRef.current;
    const limits = boundsRef.current;
    if (!measured || !current || !limits || !loaded) return;
    const face = twinAssetsFor(loaded.twinKey).landmarks as TwinLandmarks;
    setView(faceTab ? faceStageView(current, face, limits) : WHOLE_BODY);
    // loaded 는 저장할 때마다 새 값이라 트윈 키만 맞추기 조건으로 둔다.
  }, [faceTab, tab, measured, stageSize.width, stageSize.height, loaded?.twinKey]);

  const onStageLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setStageSize((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  };
  const stepZoom = (direction: 1 | -1) => {
    if (bounds) setView((current) => stepStageZoom(current, direction, bounds));
  };

  // 두 손가락 벌리기, 오므리기로 배율을 바꾸고, 확대한 뒤에는 한 손가락으로 옮긴다.
  // 손가락 수가 바뀌면 그 자리를 새 출발점으로 삼아 그림이 튀지 않게 한다.
  // 손가락 자리는 이벤트의 touches 에서 직접 읽는다. 웹의 끌기 거리(gestureState.dx)는 앞 손가락 자리가 섞여 틀릴 때가 있다.
  const gesture = useRef({
    mode: null as "pan" | "pinch" | null,
    start: WHOLE_BODY,
    distance: 0,
    x: 0,
    y: 0,
  });
  const stagePan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (event, g) =>
        event.nativeEvent.touches.length >= 2 ||
        (viewRef.current.zoom > STAGE_ZOOM.min && Math.abs(g.dx) + Math.abs(g.dy) > 4),
      onPanResponderGrant: () => {
        gesture.current.mode = null;
      },
      onPanResponderMove: (event: GestureResponderEvent) => {
        const current = boundsRef.current;
        if (!current) return;
        const [a, b] = event.nativeEvent.touches;
        if (!a) return;
        if (b) {
          const now = Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
          if (gesture.current.mode !== "pinch" || gesture.current.distance <= 0) {
            gesture.current = {
              ...gesture.current,
              mode: "pinch",
              start: viewRef.current,
              distance: now,
            };
            return;
          }
          const { start, distance } = gesture.current;
          setView(zoomStageTo(start, (start.zoom * now) / distance, current));
          return;
        }
        if (gesture.current.mode !== "pan") {
          gesture.current = {
            ...gesture.current,
            mode: "pan",
            start: viewRef.current,
            x: a.pageX,
            y: a.pageY,
          };
          return;
        }
        const { start, x, y } = gesture.current;
        if (start.zoom <= STAGE_ZOOM.min) return;
        setView({
          zoom: start.zoom,
          pan: clampStagePan(
            { x: start.pan.x + a.pageX - x, y: start.pan.y + a.pageY - y },
            start.zoom,
            current,
          ),
        });
      },
    }),
  ).current;

  const partItems = twinEditPart(tab).items;
  const active = partItems[Math.min(itemIndex[tab] ?? 0, partItems.length - 1)];

  return (
    <View style={styles.screen}>
      {/* 화면 아무 데서나 오른쪽으로 쓸면 뒤로 가는 iOS 26 쓸기를 끈다. 막대를 밀다가 화면이 넘어가지 않게,
          뒤로 가기는 「‹」 와 왼쪽 가장자리 쓸기로만 한다. */}
      <Stack.Screen options={{ fullScreenGestureEnabled: false }} />
      <OverlayHeader
        title={twin ? `${twin.name} 꾸미기` : "트윈 꾸미기"}
        onBack={back}
        titleInset={120}
        right={
          <>
            <Pressable
              role="button"
              aria-label="되돌리기"
              aria-disabled={history.length === 0}
              onPress={undo}
              style={[styles.headerIcon, history.length === 0 && styles.off]}
            >
              <UndoIcon color={history.length === 0 ? SUB : INK} />
            </Pressable>
            <Pressable
              role="button"
              onPress={() => void save()}
              style={[styles.save, dirty ? styles.saveOn : styles.saveOff]}
            >
              <Text style={[styles.saveLabel, dirty ? styles.saveLabelOn : styles.saveLabelOff]}>
                저장
              </Text>
            </Pressable>
          </>
        }
      />

      <View style={styles.stage} onLayout={onStageLayout}>
        {/* 확대와 옮김은 그림 층만 받는다. 무대 단추는 이 층 밖 형제라 단추를 누르다 손가락이 밀려도 무대가 누름을 가져가지 않는다. */}
        <View style={styles.gestureLayer} {...stagePan.panHandlers}>
          {/* 그림은 캔버스 안에서 사진을 다시 그려 확대한다. 뷰 transform 으로 늘리면 얼굴이 흐리고 머리 가장자리가 깨진다 */}
          {loaded ? (
            <TwinFigure
              twinKey={loaded.twinKey}
              params={shown}
              testID="twin-edit-figure"
              hold={hold}
              view={view}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {/* 캔버스 확대와 같은 transform 을 건 빈 층. 그리는 것은 없고, e2e 가 배율, 옮김, 트윈 몸 사각을 이 층으로 잰다 */}
          <View
            testID="twin-edit-zoom"
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                transform: [
                  { translateX: view.pan.x },
                  { translateY: view.pan.y },
                  { scale: view.zoom },
                ],
              },
            ]}
          >
            {/* 트윈 몸이 놓인 사각. 보이지 않고, e2e 가 트윈이 무대 안에 남는지 이 자리로 잰다 */}
            {bounds ? (
              <View
                testID="twin-edit-subject"
                pointerEvents="none"
                style={[styles.subjectBox, bounds.subject]}
              />
            ) : null}
          </View>
        </View>
        <View style={styles.zoomButtons}>
          <Pressable
            role="button"
            aria-label="확대"
            aria-disabled={view.zoom >= STAGE_ZOOM.max}
            disabled={view.zoom >= STAGE_ZOOM.max}
            onPress={() => stepZoom(1)}
            style={[styles.zoomButton, view.zoom >= STAGE_ZOOM.max && styles.off]}
          >
            <ZoomInIcon color={INK} />
          </Pressable>
          <Pressable
            role="button"
            aria-label="축소"
            aria-disabled={view.zoom <= STAGE_ZOOM.min}
            disabled={view.zoom <= STAGE_ZOOM.min}
            onPress={() => stepZoom(-1)}
            style={[styles.zoomButton, view.zoom <= STAGE_ZOOM.min && styles.off]}
          >
            <ZoomOutIcon color={INK} />
          </Pressable>
        </View>
        {comparing ? (
          <View style={styles.compareBadge} pointerEvents="none">
            <Text style={styles.compareBadgeText}>처음 모습</Text>
          </View>
        ) : null}
        {/* 누르고 있는 동안만 모든 항목을 처음 값으로 그린다. 손을 떼면 꾸민 모습으로 돌아간다 */}
        <Pressable
          role="button"
          aria-pressed={comparing}
          onPressIn={() => setComparing(true)}
          onPressOut={() => setComparing(false)}
          style={[styles.compare, comparing && styles.compareOn]}
        >
          <CompareIcon color={comparing ? "#fff" : INK} />
          <Text style={[styles.compareLabel, comparing && styles.compareLabelOn]}>처음과 비교</Text>
        </Pressable>
      </View>

      <View
        style={styles.panel}
        onLayout={(event) => setPanelHeight(Math.round(event.nativeEvent.layout.height))}
      >
        <View style={styles.tools}>
          {tab === "base" ? (
            <View style={styles.like}>
              <View style={styles.likeHead}>
                <Text style={styles.likeTitle}>기본 모습</Text>
                <Pressable role="button" onPress={resetFace} style={styles.resetButton}>
                  <Text style={styles.resetLabel}>기본값으로</Text>
                </Pressable>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View role="radiogroup" aria-label="기본 모습" style={styles.presets}>
                  {siblings.map((item) => {
                    const on = item.key === loaded?.twinKey;
                    return (
                      <Pressable
                        key={item.key}
                        role="radio"
                        aria-checked={on}
                        aria-label={item.name}
                        onPress={() => {
                          if (!on)
                            toast.show("기본 모습은 바꿀 수 없어요", undefined, {
                              bottom: TOAST_BOTTOM,
                            });
                        }}
                        style={styles.preset}
                      >
                        <View style={[styles.face, on ? styles.faceOn : styles.faceLocked]}>
                          <TwinFace twinKey={item.key} size={FACE - 4} />
                        </View>
                        <Text style={styles.presetName}>{item.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          ) : active && active.control === "pick" && loaded ? (
            <PickRow
              item={active}
              twinKey={loaded.twinKey}
              draft={draft}
              onPick={(value) => choose(active.key, value)}
            />
          ) : active && active.control === "slider" ? (
            <View style={styles.itemBox}>
              {partItems.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View role="tablist" aria-label="조절 항목" style={styles.itemChips}>
                    {partItems.map((entry, index) => {
                      const on = entry.key === active.key;
                      return (
                        <Pressable
                          key={entry.key}
                          role="tab"
                          aria-selected={on}
                          onPress={() => setItemIndex((current) => ({ ...current, [tab]: index }))}
                          style={[styles.itemChip, on && styles.itemChipOn]}
                        >
                          <Text style={[styles.itemChipLabel, on && styles.itemChipLabelOn]}>
                            {entry.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </ScrollView>
              ) : null}
              <ValueSlider
                label={active.label}
                value={twinParamValue(draft, active.key)}
                min={active.range.min}
                max={active.range.max}
                lowLabel={active.lowLabel}
                highLabel={active.highLabel}
                onSlideStart={remember}
                onChange={(value) => change({ [active.key]: value })}
              />
            </View>
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.tabs, { paddingBottom: insets.bottom }]}
          contentContainerStyle={styles.tabsInner}
        >
          <View role="tablist" aria-label="꾸미기 항목" style={styles.tabsRow}>
            {TWIN_EDIT_PARTS.map(({ key, label }) => {
              const selected = key === tab;
              return (
                <Pressable
                  key={key}
                  role="tab"
                  aria-selected={selected}
                  onPress={() => pickTab(key)}
                  style={styles.tab}
                >
                  <Text style={[styles.tabLabel, selected && styles.tabLabelOn]}>{label}</Text>
                  <View style={[styles.tabBar, selected && styles.tabBarOn]} />
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <OverlaySheet
        visible={leaveOpen}
        title="저장하지 않고 나갈까요?"
        onClose={() => setLeaveOpen(false)}
      >
        <Text style={styles.sheetBody}>바꾼 모습은 사라져요</Text>
        <View style={styles.sheetButtons}>
          <Pressable role="button" onPress={leave} style={[styles.sheetButton, styles.sheetLeave]}>
            <Text style={styles.sheetLeaveLabel}>나가기</Text>
          </Pressable>
          <Pressable
            role="button"
            onPress={() => setLeaveOpen(false)}
            style={[styles.sheetButton, styles.sheetStay]}
          >
            <Text style={styles.sheetStayLabel}>계속 꾸미기</Text>
          </Pressable>
        </View>
      </OverlaySheet>
    </View>
  );
}

interface PickRowProps {
  item: TwinPickItem;
  twinKey: PresetTwinKey;
  draft: TwinParams;
  onPick: (value: string | null) => void;
}

/**
 * 「헤어」, 「메이크업」 썸네일 가로 목록. 고른 샘플은 체리 테두리다.
 * 헤어는 칸 그림이 없으면 「준비 중」 으로 흐리게 두고 누를 수 없다. 메이크업은 맨 앞이 「없음」 이다.
 */
function PickRow({ item, twinKey, draft, onPick }: PickRowProps) {
  const hairNow = twinHairOf(twinKey, draft);
  const current: string | null = item.key === "hair" ? hairNow : (draft.makeup ?? null);
  const options: { value: string | null; name: string }[] = [
    ...(item.noneLabel ? [{ value: null, name: item.noneLabel }] : []),
    ...item.options.map((value) => ({
      value,
      name: (item.names as Readonly<Record<string, string>>)[value] ?? value,
    })),
  ];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View role="radiogroup" aria-label={item.label} style={styles.presets}>
        {options.map(({ value, name }) => {
          const on = value === current;
          const ready = item.key !== "hair" || hasTwinHair(twinKey, value as TwinHair);
          return (
            <Pressable
              key={value ?? "none"}
              role="radio"
              aria-checked={on}
              aria-disabled={!ready}
              aria-label={ready ? name : `${name}, 준비 중`}
              disabled={!ready}
              onPress={() => onPick(value)}
              style={styles.preset}
            >
              <View style={[styles.thumbRing, on && styles.faceOn, !ready && styles.thumbOff]}>
                {ready ? (
                  <TwinStyleThumb
                    twinKey={twinKey}
                    hair={item.key === "hair" ? (value as TwinHair) : draft.hair}
                    makeup={
                      item.key === "makeup"
                        ? ((value as TwinMakeup | null) ?? undefined)
                        : undefined
                    }
                    size={THUMB}
                    zoom={item.key === "hair" ? "head" : "face"}
                  />
                ) : (
                  <View style={styles.thumbWait}>
                    <Text style={styles.thumbWaitLabel}>준비 중</Text>
                  </View>
                )}
              </View>
              <Text numberOfLines={1} style={[styles.presetName, !ready && styles.presetNameOff]}>
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const FACE = 54;
const THUMB = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  headerIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.5 },
  save: {
    height: 36,
    marginLeft: 4,
    marginRight: 8,
    paddingHorizontal: 16,
    borderRadius: 18,
    justifyContent: "center",
  },
  saveOn: { backgroundColor: INK },
  saveOff: { backgroundColor: LINE },
  saveLabel: { fontSize: 14, fontWeight: "700" },
  saveLabelOn: { color: "#fff" },
  saveLabelOff: { color: SUB },
  stage: { flex: 1, minHeight: 0, overflow: "hidden" },
  // 웹에서는 두 손가락 벌리기가 브라우저 화면 확대로 새지 않게 무대 그림 층의 기본 터치 동작을 끈다.
  gestureLayer: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, touchAction: "none" },
  subjectBox: { position: "absolute" },
  // 「처음과 비교」 는 오른쪽 아래, 확대 단추는 왼쪽 아래에 세로로 둔다.
  zoomButtons: { position: "absolute", left: 12, bottom: 12, gap: 8 },
  zoomButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    boxShadow: "0px 1px 6px rgba(0,0,0,0.1)",
  },
  compareBadge: {
    position: "absolute",
    alignSelf: "center",
    top: 14,
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 14,
    justifyContent: "center",
    backgroundColor: INK,
  },
  compareBadgeText: { fontSize: 12, fontWeight: "700", color: "#fff" },
  compare: {
    position: "absolute",
    right: 12,
    bottom: 12,
    height: 44,
    minWidth: 112,
    paddingHorizontal: 14,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#fff",
    boxShadow: "0px 1px 6px rgba(0,0,0,0.1)",
  },
  compareOn: { backgroundColor: INK },
  compareLabel: { fontSize: 13, fontWeight: "700", color: INK },
  compareLabelOn: { color: "#fff" },
  panel: { borderTopWidth: 1, borderTopColor: LINE, backgroundColor: "#fff" },
  tools: { minHeight: 132, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10 },
  like: { gap: 10 },
  itemBox: { gap: 6 },
  itemChips: { flexDirection: "row", gap: 6 },
  itemChip: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    justifyContent: "center",
    backgroundColor: CARD,
  },
  itemChipOn: { backgroundColor: INK },
  itemChipLabel: { fontSize: 13, fontWeight: "600", color: SUB },
  itemChipLabelOn: { color: "#fff" },
  likeHead: { flexDirection: "row", alignItems: "center" },
  likeTitle: { flex: 1, fontSize: 13, fontWeight: "600", color: SUB },
  resetButton: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    justifyContent: "center",
    backgroundColor: CARD,
  },
  resetLabel: { fontSize: 12, fontWeight: "600", color: INK },
  presets: { flexDirection: "row", gap: 14, padding: 2 },
  preset: { alignItems: "center", gap: 5 },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    overflow: "hidden",
    borderWidth: 2,
    backgroundColor: CARD,
  },
  faceOn: { borderColor: ACCENT },
  faceLocked: { borderColor: "transparent", opacity: 0.4 },
  presetName: { maxWidth: THUMB + 20, fontSize: 12, fontWeight: "600", color: INK },
  presetNameOff: { color: SUB },
  thumbRing: {
    width: THUMB + 4,
    height: THUMB + 4,
    borderRadius: (THUMB + 4) / 2,
    borderWidth: 2,
    borderColor: "transparent",
    overflow: "hidden",
  },
  thumbOff: { opacity: 0.4 },
  thumbWait: {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CARD,
  },
  thumbWaitLabel: { fontSize: 11, fontWeight: "600", color: SUB },
  tabs: { flexGrow: 0, borderTopWidth: 1, borderTopColor: LINE },
  tabsInner: { flexGrow: 1 },
  tabsRow: { flexGrow: 1, flexDirection: "row" },
  // 탭이 화면 폭에 들어가면 나눠 채우고, 넘치면 가로로 민다.
  tab: {
    flexGrow: 1,
    height: 48,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  tabBar: { width: 28, height: 2, borderRadius: 1, backgroundColor: "transparent" },
  tabBarOn: { backgroundColor: INK },
  tabLabel: { fontSize: 14, fontWeight: "500", color: SUB },
  tabLabelOn: { fontWeight: "700", color: INK },
  sheetBody: { fontSize: 15, lineHeight: 22, color: SUB },
  sheetButtons: { flexDirection: "row", gap: 8 },
  sheetButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetLeave: { backgroundColor: CARD },
  sheetLeaveLabel: { fontSize: 15, fontWeight: "700", color: INK },
  sheetStay: { backgroundColor: INK },
  sheetStayLabel: { fontSize: 15, fontWeight: "700", color: "#fff" },
});
