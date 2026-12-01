import {
  BODY_PRESET_NAMES,
  BODY_PRESET_SHAPES,
  BODY_PRESETS,
  clampParam,
  DEFAULT_TWIN_PARAMS,
  parseHeightCm,
  presetTwin,
  sameTwinParams,
  STRETCH_STEP,
  TWIN_PARAM_RANGES,
  type BodyPreset,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinParams,
  type TwinParamsNumberKey,
} from "@nuno/twin";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadCurrentTwin, loadTwinParams, saveTwinLook } from "../../src/composition/twin";
import { useAppToast } from "../../src/ui/app-toast";
import { BackIcon, UndoIcon } from "../../src/ui/line-icon";
import { TWIN_ASSETS } from "../../src/ui/twin-assets";
import { TwinFigure } from "../../src/ui/twin-figure";
import { twinFrame } from "../../src/ui/twin-figure-frame";
import { ValueSlider } from "../../src/ui/value-slider";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const CARD = "#F6F5F3";
const ACCENT = "#B8233F";

type BodyKey = "bodyPreset" | "shoulderWidth" | "stretchX" | "stretchY" | "heightCm";
type StretchKey = "stretchX" | "stretchY";

const bodyOf = (params: TwinParams): Pick<TwinParams, BodyKey> => ({
  bodyPreset: params.bodyPreset,
  shoulderWidth: params.shoulderWidth,
  stretchX: params.stretchX,
  stretchY: params.stretchY,
  heightCm: params.heightCm,
});

const HEIGHT_RANGE = TWIN_PARAM_RANGES.heightCm;
const HEIGHT_GUIDE = `키는 ${HEIGHT_RANGE.min}~${HEIGHT_RANGE.max}cm 사이 숫자로 넣어 주세요`;

/** 「처음과 비교」 의 처음 체형. 얼굴 막대는 지금 값 그대로 두고 체형 칸만 처음 값이다 */
const originalBody = (params: TwinParams): TwinParams => ({
  ...params,
  ...bodyOf(DEFAULT_TWIN_PARAMS),
});

interface Loaded {
  twinKey: PresetTwinKey;
  saved: TwinParams;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 체형 편집. 「트윈」 칸 「체형」 버튼과 「트윈 꾸미기」 의 「체형」 탭이 연다.
 * 「체형 고르기」 칩, 「어깨 폭」 막대, 「직접 늘려 맞추기」 로 트윈 몸을 고친다. 미는 동안 서버를 부르지 않는다.
 * 「저장」 은 체형 칸만 그 트윈의 새 판으로 적고 앞 화면으로 돌아간다.
 */
export default function TwinBodyScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<TwinParams>(DEFAULT_TWIN_PARAMS);
  const [history, setHistory] = useState<TwinParams[]>([]);
  const [comparing, setComparing] = useState(false);
  const [handles, setHandles] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [pose, setPose] = useState<number[][] | null>(null);
  // 키 칸에 넣는 중인 글자. null 이면 지금 키를 그대로 보인다. 맞는 키가 되는 글자만 트윈에 반영한다.
  const [heightText, setHeightText] = useState<string | null>(null);
  const [heightLeft, setHeightLeft] = useState(false);
  const heightInvalid = heightText !== null && parseHeightCm(heightText) === null;
  // 안내 글은 세 자리를 다 넣었거나 칸을 떠난 뒤에 보인다. 넣는 중인 「17」 에는 띄우지 않는다.
  const heightGuide = heightInvalid && (heightLeft || (heightText?.length ?? 0) >= 3);

  useEffect(() => {
    let live = true;
    void (async () => {
      const twinKey = await loadCurrentTwin();
      const saved = await loadTwinParams(twinKey);
      if (!live) return;
      setLoaded({ twinKey, saved });
      setDraft(saved);
    })();
    return () => {
      live = false;
    };
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/twin"));
  const dirty = loaded !== null && !sameTwinParams(loaded.saved, draft);

  // 바꾸기 전 값을 「되돌리기」 목록에 쌓는다. 막대와 손잡이는 한 번 밀 때 값이 처음 바뀌기 직전에 한 번만 쌓는다.
  // 값을 바꾸면 「처음과 비교」 를 끈다.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const remember = useCallback(() => setHistory((items) => [...items, draftRef.current]), []);
  const change = useCallback((patch: Partial<TwinParams>) => {
    setComparing(false);
    setDraft((current) => ({ ...current, ...patch }));
  }, []);
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setComparing(false);
    setHeightText(null);
    setHistory((items) => items.slice(0, -1));
    setDraft(previous);
  };

  const pickPreset = (bodyPreset: BodyPreset) => {
    if (draft.bodyPreset === bodyPreset) return;
    remember();
    change({ bodyPreset });
  };
  const step = (key: TwinParamsNumberKey, delta: number) => {
    const next = clampParam(key, draft[key] + delta);
    if (next === draft[key]) return;
    remember();
    change({ [key]: next });
  };

  const typeHeight = (text: string) => {
    const digits = text.replace(/[^0-9]/g, "").slice(0, 3);
    setHeightText(digits);
    setHeightLeft(false);
    const heightCm = parseHeightCm(digits);
    if (heightCm === null || heightCm === draft.heightCm) return;
    remember();
    change({ heightCm });
  };
  const stepHeight = (delta: number) => {
    setHeightText(null);
    step("heightCm", delta);
  };

  const save = async () => {
    if (!loaded || saving) return;
    if (heightInvalid) {
      setHeightLeft(true);
      toast.show(HEIGHT_GUIDE);
      return;
    }
    if (!dirty) {
      toast.show("바뀐 것이 없어요");
      return;
    }
    setSaving(true);
    try {
      await saveTwinLook(loaded.twinKey, bodyOf(draft));
      setLoaded({ ...loaded, saved: draft });
      setHistory([]);
      setHeightText(null);
      toast.show("체형을 저장했어요. 옷 핏 미리보기에 바로 써요");
      back();
    } catch {
      toast.show("저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    } finally {
      setSaving(false);
    }
  };

  const onStageLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setStage((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  };

  const twin = loaded ? presetTwin(loaded.twinKey) : null;
  const landmarks = loaded ? (TWIN_ASSETS[loaded.twinKey].landmarks as TwinLandmarks) : null;
  // 손잡이 틀은 옮긴 몸 점을 둘러싼다. 늘리면 틀도 함께 커진다.
  const bodyBox = useMemo<Box | null>(() => {
    if (!landmarks || !pose || stage.width === 0) return null;
    const frame = twinFrame(stage.width, stage.height, landmarks.image, draft.heightCm);
    const xs = pose.map((point) => frame.left + (point[0] ?? 0.5) * frame.width);
    const ys = pose.map((point) => frame.top + (point[1] ?? 0.5) * frame.height);
    const left = Math.min(...xs) - 10;
    const right = Math.max(...xs) + 10;
    // 몸 점 맨 위는 눈이라 머리 위까지 틀을 올린다.
    const top = Math.min(...ys) - frame.height * 0.07;
    const bottom = Math.max(...ys) + 4;
    return { left, top, width: right - left, height: bottom - top };
  }, [landmarks, pose, stage.width, stage.height, draft.heightCm]);

  const stageHeight = Math.min(360, Math.max(260, screenHeight * 0.42));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" onPress={back} style={styles.headerIcon}>
          <BackIcon color={INK} />
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.title} numberOfLines={1}>
          {twin ? `${twin.name} 체형` : "체형"}
        </Text>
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
      </View>

      <View style={[styles.stage, { height: stageHeight }]} onLayout={onStageLayout}>
        {loaded ? (
          <TwinFigure
            twinKey={loaded.twinKey}
            params={draft}
            testID="twin-body-figure"
            style={StyleSheet.absoluteFill}
            onPose={setPose}
          />
        ) : null}
        {loaded && comparing ? (
          <>
            {/* 왼쪽 반에 처음 체형을 흐리게 겹친다(와이어프레임 v31). 두 그림은 같은 자리에 같은 크기로 그린다 */}
            <View style={styles.compareHalf} pointerEvents="none">
              <TwinFigure
                twinKey={loaded.twinKey}
                params={originalBody(draft)}
                testID="twin-body-original"
                background="transparent"
                style={[styles.compareFigure, { width: stage.width }]}
              />
            </View>
            <View style={styles.compareLine} pointerEvents="none" />
            <View style={[styles.pill, styles.pillLeft]} pointerEvents="none">
              <Text style={styles.pillText}>처음</Text>
            </View>
            <View style={[styles.pill, styles.pillRight, styles.pillInk]} pointerEvents="none">
              <Text style={[styles.pillText, styles.pillTextInk]}>지금</Text>
            </View>
          </>
        ) : null}
        <View style={styles.heightPill} pointerEvents="none">
          <Text style={styles.pillText}>키 {draft.heightCm}cm</Text>
        </View>
        {handles && bodyBox ? (
          <StretchHandles
            box={bodyBox}
            stretchX={draft.stretchX}
            stretchY={draft.stretchY}
            onStart={remember}
            onChange={change}
          />
        ) : null}
        <Pressable
          role="button"
          aria-pressed={comparing}
          onPress={() => setComparing((value) => !value)}
          style={[styles.compare, comparing && styles.compareOn]}
        >
          <Text style={[styles.compareLabel, comparing && styles.compareLabelOn]}>처음과 비교</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={[styles.bodyContent, { paddingBottom: 24 + insets.bottom }]}
      >
        <Text style={[styles.section, styles.sectionFirst]}>체형 고르기</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View role="radiogroup" aria-label="체형 고르기" style={styles.chips}>
            {BODY_PRESETS.map((key) => {
              const on = draft.bodyPreset === key;
              const shape = BODY_PRESET_SHAPES[key];
              const widen = (shape.shoulder + shape.waist + shape.hip) / 3;
              return (
                <Pressable
                  key={key}
                  role="radio"
                  aria-checked={on}
                  aria-label={BODY_PRESET_NAMES[key]}
                  onPress={() => pickPreset(key)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <View style={styles.chipImageBox}>
                    {loaded ? (
                      <Image
                        source={TWIN_ASSETS[loaded.twinKey].base}
                        style={[styles.chipImage, { transform: [{ scaleX: widen }] }]}
                      />
                    ) : null}
                  </View>
                  <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>
                    {BODY_PRESET_NAMES[key]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>

        <Text style={styles.section}>세부 조절 (0 은 보통 체형)</Text>
        <View style={styles.card}>
          <View style={styles.sliderRow}>
            <Text style={styles.rowName}>어깨 폭</Text>
            <StepButton
              label="어깨 폭 줄이기"
              sign="−"
              disabled={draft.shoulderWidth <= TWIN_PARAM_RANGES.shoulderWidth.min}
              onPress={() => step("shoulderWidth", -1)}
            />
            <View style={styles.sliderBox}>
              <ValueSlider
                label="어깨 폭"
                value={draft.shoulderWidth}
                min={TWIN_PARAM_RANGES.shoulderWidth.min}
                max={TWIN_PARAM_RANGES.shoulderWidth.max}
                onSlideStart={remember}
                onChange={(shoulderWidth) => change({ shoulderWidth })}
              />
            </View>
            <StepButton
              label="어깨 폭 늘리기"
              sign="+"
              disabled={draft.shoulderWidth >= TWIN_PARAM_RANGES.shoulderWidth.max}
              onPress={() => step("shoulderWidth", 1)}
            />
          </View>
        </View>

        <Text style={styles.section}>치수로 맞추기</Text>
        <View style={styles.card}>
          <View style={styles.stretchRow}>
            <Text style={styles.rowName}>키</Text>
            <View style={styles.stepper}>
              <StepButton
                label="키 줄이기"
                sign="−"
                disabled={!heightInvalid && draft.heightCm <= HEIGHT_RANGE.min}
                onPress={() => stepHeight(-1)}
              />
              <View style={styles.heightField}>
                <TextInput
                  aria-label="키"
                  aria-invalid={heightInvalid}
                  aria-describedby={heightGuide ? "twin-height-guide" : undefined}
                  value={heightText ?? String(draft.heightCm)}
                  onChangeText={typeHeight}
                  onBlur={() => {
                    if (heightInvalid) setHeightLeft(true);
                    else setHeightText(null);
                  }}
                  inputMode="numeric"
                  keyboardType="number-pad"
                  maxLength={3}
                  selectTextOnFocus
                  style={[styles.heightInput, heightGuide && styles.heightInputBad]}
                />
                <Text style={styles.heightUnit}>cm</Text>
              </View>
              <StepButton
                label="키 늘리기"
                sign="+"
                disabled={!heightInvalid && draft.heightCm >= HEIGHT_RANGE.max}
                onPress={() => stepHeight(1)}
              />
            </View>
          </View>
          {heightGuide ? (
            <Text nativeID="twin-height-guide" style={styles.heightGuide}>
              {HEIGHT_GUIDE}
            </Text>
          ) : null}
        </View>

        <Text style={styles.section}>직접 늘려 맞추기</Text>
        <View style={styles.card}>
          <Text style={styles.cardNote}>트윈을 위아래, 좌우로 늘리거나 줄여 맞춰 볼 수 있어요</Text>
          {(
            [
              ["stretchY", "위아래"],
              ["stretchX", "좌우"],
            ] as const
          ).map(([key, name]) => (
            <View key={key} style={styles.stretchRow}>
              <Text style={styles.rowName}>{name}</Text>
              <View style={styles.stepper}>
                <StepButton
                  label={`${name} 줄이기`}
                  sign="−"
                  disabled={draft[key] <= TWIN_PARAM_RANGES[key].min}
                  onPress={() => step(key, -STRETCH_STEP)}
                />
                <Text style={styles.stepValue}>{draft[key]}%</Text>
                <StepButton
                  label={`${name} 늘리기`}
                  sign="+"
                  disabled={draft[key] >= TWIN_PARAM_RANGES[key].max}
                  onPress={() => step(key, STRETCH_STEP)}
                />
              </View>
            </View>
          ))}
          <Pressable
            role="button"
            onPress={() => setHandles((value) => !value)}
            style={styles.handleToggle}
          >
            <Text style={styles.handleToggleLabel}>
              {handles ? "손잡이 숨기기" : "트윈 위에 손잡이 보이기"}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.note}>
          체형은 옷 핏을 미리 보는 데만 써요. 다른 사람에게 숫자를 보여 주지 않아요.
        </Text>
      </ScrollView>
    </View>
  );
}

function StepButton({
  label,
  sign,
  disabled,
  onPress,
}: {
  label: string;
  sign: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      role="button"
      aria-label={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.stepButton, disabled && styles.off]}
    >
      <Text style={styles.stepSign}>{sign}</Text>
    </Pressable>
  );
}

const GRIP = 22;

interface GripSpec {
  key: StretchKey;
  /** 오른쪽 손잡이는 오른쪽으로 끌면, 왼쪽 손잡이는 왼쪽으로 끌면 늘어난다 */
  direction: 1 | -1;
  label: string;
}

const GRIPS: readonly GripSpec[] = [
  { key: "stretchY", direction: 1, label: "위아래로 늘리거나 줄이기" },
  { key: "stretchX", direction: -1, label: "좌우로 늘리거나 줄이기, 왼쪽 손잡이" },
  { key: "stretchX", direction: 1, label: "좌우로 늘리거나 줄이기, 오른쪽 손잡이" },
];

/**
 * 「트윈 위에 손잡이 보이기」 의 점선 틀과 손잡이 셋. 위 손잡이는 위아래, 양옆 손잡이는 좌우를 늘리고 줄인다.
 * 끈 거리를 틀 크기 대비 비율로 바꿔 %에 곱한다. 값은 끝값 안으로 자른다.
 */
function StretchHandles({
  box,
  stretchX,
  stretchY,
  onStart,
  onChange,
}: {
  box: Box;
  stretchX: number;
  stretchY: number;
  onStart: () => void;
  onChange: (patch: Partial<TwinParams>) => void;
}) {
  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.handleFrame,
        { left: box.left, top: box.top, width: box.width, height: box.height },
      ]}
    >
      {GRIPS.map((grip) => (
        <Grip
          key={`${grip.key}-${grip.direction}`}
          grip={grip}
          box={box}
          value={grip.key === "stretchX" ? stretchX : stretchY}
          onStart={onStart}
          onChange={onChange}
        />
      ))}
    </View>
  );
}

function Grip({
  grip,
  box,
  value,
  onStart,
  onChange,
}: {
  grip: GripSpec;
  box: Box;
  value: number;
  onStart: () => void;
  onChange: (patch: Partial<TwinParams>) => void;
}) {
  const latest = useRef({ box, value, onStart, onChange });
  latest.current = { box, value, onStart, onChange };
  // 끌기 시작할 때의 값과 틀 크기. 끄는 동안 틀이 커져도 처음 크기로 계산해 값이 튀지 않는다.
  const start = useRef({ value: 0, size: 1, untouched: true });
  const { min, max } = TWIN_PARAM_RANGES[grip.key];

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const { box: now, value: current } = latest.current;
          start.current = {
            value: current,
            size: Math.max(1, grip.key === "stretchX" ? now.width / 2 : now.height),
            untouched: true,
          };
        },
        onPanResponderMove: (_event, gesture) => {
          const moved = grip.key === "stretchX" ? gesture.dx * grip.direction : -gesture.dy;
          const begin = start.current;
          const next = clampParam(grip.key, Math.round(begin.value * (1 + moved / begin.size)));
          if (next === latest.current.value) return;
          if (begin.untouched) {
            begin.untouched = false;
            latest.current.onStart();
          }
          latest.current.onChange({ [grip.key]: next });
        },
      }),
    [grip],
  );

  const place =
    grip.key === "stretchY"
      ? { left: box.width / 2 - GRIP / 2, top: -GRIP / 2 }
      : grip.direction < 0
        ? { left: -GRIP / 2, top: box.height / 2 - GRIP / 2 }
        : { left: box.width - GRIP / 2, top: box.height / 2 - GRIP / 2 };

  return (
    <View
      role="slider"
      aria-label={grip.label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      accessibilityValue={{ min, max, now: value }}
      style={[styles.grip, place, grip.key === "stretchY" ? styles.gripY : styles.gripX]}
      {...responder.panHandlers}
    />
  );
}

const CHIP_IMAGE = { width: 64, height: 72 } as const;
/** 트윈 기본 사진의 세로 / 가로 비율(900 x 1205) */
const PHOTO_TALL = 1205 / 900;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 4,
    paddingRight: 12,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  headerIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.35 },
  title: { flex: 1, textAlign: "center", fontSize: 16, fontWeight: "700", color: INK },
  save: {
    height: 36,
    marginLeft: 4,
    paddingHorizontal: 16,
    borderRadius: 18,
    justifyContent: "center",
  },
  saveOn: { backgroundColor: INK },
  saveOff: { backgroundColor: LINE },
  saveLabel: { fontSize: 14, fontWeight: "700" },
  saveLabelOn: { color: "#fff" },
  saveLabelOff: { color: SUB },
  // 웹에서 손잡이를 끄는 동안 머리 줄 글자가 선택되지 않게 한다.
  stage: { overflow: "hidden", userSelect: "none" },
  compareHalf: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: "50%",
    overflow: "hidden",
    opacity: 0.45,
  },
  compareFigure: { position: "absolute", left: 0, top: 0, bottom: 0 },
  compareLine: {
    position: "absolute",
    left: "50%",
    top: 0,
    bottom: 0,
    width: 2,
    marginLeft: -1,
    backgroundColor: "rgba(255,255,255,0.6)",
  },
  pill: {
    position: "absolute",
    top: 12,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.9)",
  },
  pillLeft: { left: 12 },
  pillRight: { right: 12 },
  pillInk: { backgroundColor: INK },
  pillText: { fontSize: 12, fontWeight: "700", color: INK },
  pillTextInk: { color: "#fff" },
  compare: {
    position: "absolute",
    right: 12,
    bottom: 12,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.9)",
  },
  compareOn: { backgroundColor: INK },
  compareLabel: { fontSize: 13, fontWeight: "700", color: INK },
  compareLabelOn: { color: "#fff" },
  handleFrame: {
    position: "absolute",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: INK,
    borderRadius: 10,
  },
  grip: {
    position: "absolute",
    width: GRIP,
    height: GRIP,
    borderRadius: GRIP / 2,
    borderWidth: 2,
    borderColor: INK,
    backgroundColor: "#fff",
  },
  gripX: { cursor: "ew-resize" },
  gripY: { cursor: "ns-resize" },
  body: { flex: 1 },
  bodyContent: { paddingHorizontal: 16, paddingTop: 14 },
  section: { marginTop: 22, marginBottom: 10, fontSize: 13, fontWeight: "700", color: SUB },
  sectionFirst: { marginTop: 0 },
  chips: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  chip: {
    alignItems: "center",
    gap: 6,
    padding: 6,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: CARD,
  },
  chipOn: { borderColor: ACCENT, backgroundColor: "#fff" },
  chipImageBox: {
    width: CHIP_IMAGE.width,
    height: CHIP_IMAGE.height,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#E9E4E6",
  },
  // 기본 사진을 2.5배로 키워 몸통이 칸 가운데 오게 한다(와이어프레임 칩 그림과 같은 자리).
  chipImage: {
    position: "absolute",
    width: CHIP_IMAGE.width * 2.5,
    height: CHIP_IMAGE.width * 2.5 * PHOTO_TALL,
    left: -CHIP_IMAGE.width * 0.75,
    top: -CHIP_IMAGE.width * 0.95,
  },
  chipLabel: { fontSize: 12, fontWeight: "600", color: SUB },
  chipLabelOn: { fontWeight: "700", color: INK },
  card: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: CARD },
  cardNote: { marginBottom: 10, fontSize: 13, lineHeight: 19, color: SUB },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sliderBox: { flex: 1, minWidth: 0 },
  rowName: { minWidth: 48, fontSize: 15, fontWeight: "700", color: INK },
  stepButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: LINE,
  },
  stepSign: { fontSize: 18, lineHeight: 20, fontWeight: "600", color: INK },
  stretchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 12 },
  stepValue: { minWidth: 48, textAlign: "center", fontSize: 15, fontWeight: "700", color: INK },
  handleToggle: {
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: LINE,
  },
  handleToggleLabel: { fontSize: 14, fontWeight: "700", color: INK },
  heightPill: {
    position: "absolute",
    left: 12,
    bottom: 12,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.9)",
  },
  heightField: { flexDirection: "row", alignItems: "center", gap: 4 },
  heightInput: {
    width: 56,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: "#fff",
    textAlign: "center",
    fontSize: 15,
    fontWeight: "700",
    color: INK,
  },
  heightInputBad: { borderColor: ACCENT },
  heightUnit: { fontSize: 14, fontWeight: "600", color: SUB },
  heightGuide: { marginTop: -4, marginBottom: 8, fontSize: 13, lineHeight: 19, color: ACCENT },
  note: { marginTop: 18, fontSize: 13, lineHeight: 19, color: SUB },
});
