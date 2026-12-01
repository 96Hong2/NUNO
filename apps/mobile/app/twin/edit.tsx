import {
  DEFAULT_TWIN_PARAMS,
  PRESET_TWINS,
  presetTwin,
  sameTwinParams,
  TWIN_PARAM_RANGES,
  type PresetTwinKey,
  type TwinParams,
} from "@nuno/twin";
import { useFocusEffect, useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { loadCurrentTwin, loadTwinParams, saveTwinLook } from "../../src/composition/twin";
import { useAppToast } from "../../src/ui/app-toast";
import { BackIcon, UndoIcon } from "../../src/ui/line-icon";
import { OverlaySheet } from "../../src/ui/overlay-sheet";
import { TWIN_ASSETS } from "../../src/ui/twin-assets";
import { TwinFigure } from "../../src/ui/twin-figure";
import { ValueSlider } from "../../src/ui/value-slider";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const CARD = "#F6F5F3";
const ACCENT = "#B8233F";

type EditTab = "like" | "shape" | "eye";

// 아래 탭. 「체형」 은 체형 편집 화면을 연다. 「메이크업」, 「헤어」, 「새 트윈」 은 1차 출시에 두지 않는다.
const TABS: readonly { key: EditTab | "body"; label: string }[] = [
  { key: "like", label: "기본 모습" },
  { key: "shape", label: "얼굴형" },
  { key: "eye", label: "눈" },
  { key: "body", label: "체형" },
];

/** 알림 띠를 아래 막대와 탭 줄 위로 띄운다 */
const TOAST_BOTTOM = 196;

const isEditTab = (value: unknown): value is EditTab =>
  value === "like" || value === "shape" || value === "eye";

interface Loaded {
  twinKey: PresetTwinKey;
  saved: TwinParams;
}

/**
 * 「트윈 꾸미기」. 「얼굴형」 의 「얼굴 폭」, 「눈」 의 「눈 크기」 막대로 트윈 얼굴을 다듬는다.
 * 「저장」 은 막대 값을 그 트윈의 새 판으로 적는다. 저장하지 않고 나가면 먼저 묻는다.
 * 「기본 모습」 은 지금 트윈만 고를 수 있고, 다른 기본 모습을 누르면 바꿀 수 없다고 알린다.
 */
export default function TwinEditScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<EditTab>(isEditTab(tabParam) ? tabParam : "shape");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<TwinParams>(DEFAULT_TWIN_PARAMS);
  const [history, setHistory] = useState<TwinParams[]>([]);
  const [comparing, setComparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pendingLeave = useRef<(() => void) | null>(null);

  // 화면에 돌아올 때마다 저장한 값을 다시 읽는다. 「체형」 탭이 연 체형 편집에서 저장한 체형 칸을
  // 그림, 「되돌리기」 목록에 반영하고, 아직 저장하지 않은 얼굴 막대 값은 그대로 둔다.
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        const twinKey = await loadCurrentTwin();
        const saved = await loadTwinParams(twinKey);
        if (!live) return;
        const keepFace = (item: TwinParams): TwinParams => ({
          ...saved,
          faceWidth: item.faceWidth,
          eyeSize: item.eyeSize,
        });
        setLoaded({ twinKey, saved });
        setDraft((current) => (opened.current ? keepFace(current) : saved));
        setHistory((items) => items.map(keepFace));
        opened.current = true;
      })();
      return () => {
        live = false;
      };
    }, []),
  );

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
  // 값을 바꾸면 「처음과 비교」 를 끈다. 켠 채로 두면 바꾼 값이 무대에 보이지 않는다.
  const remember = () => setHistory((items) => [...items, draft]);
  const change = (patch: Partial<TwinParams>) => {
    setComparing(false);
    setDraft((current) => ({ ...current, ...patch }));
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setComparing(false);
    setHistory((items) => items.slice(0, -1));
    setDraft(previous);
  };
  const resetFace = () => {
    if (
      draft.faceWidth === DEFAULT_TWIN_PARAMS.faceWidth &&
      draft.eyeSize === DEFAULT_TWIN_PARAMS.eyeSize
    )
      return;
    remember();
    change({ faceWidth: DEFAULT_TWIN_PARAMS.faceWidth, eyeSize: DEFAULT_TWIN_PARAMS.eyeSize });
  };

  const save = async () => {
    if (!loaded || saving) return;
    if (!dirty) {
      toast.show("바뀐 것이 없어요", undefined, { bottom: TOAST_BOTTOM });
      return;
    }
    setSaving(true);
    try {
      await saveTwinLook(loaded.twinKey, { faceWidth: draft.faceWidth, eyeSize: draft.eyeSize });
      setLoaded({ ...loaded, saved: draft });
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

  const pickTab = (key: EditTab | "body") => {
    if (key === "body") router.push("/twin/body");
    else setTab(key);
  };

  const twin = loaded ? presetTwin(loaded.twinKey) : null;
  const siblings = twin ? PRESET_TWINS.filter((item) => item.kind === twin.kind) : [];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" onPress={back} style={styles.headerIcon}>
          <BackIcon color={INK} />
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.title} numberOfLines={1}>
          {twin ? `${twin.name} 꾸미기` : "트윈 꾸미기"}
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

      <View style={styles.stage}>
        {loaded ? (
          <TwinFigure
            twinKey={loaded.twinKey}
            params={comparing ? loaded.saved : draft}
            testID="twin-edit-figure"
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {comparing ? (
          <View style={styles.compareBadge} pointerEvents="none">
            <Text style={styles.compareBadgeText}>저장한 모습</Text>
          </View>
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

      <View style={styles.panel}>
        <View style={styles.tools}>
          {tab === "like" ? (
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
                          <Image source={TWIN_ASSETS[item.key].base} style={styles.faceImage} />
                        </View>
                        <Text style={styles.presetName}>{item.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          ) : tab === "shape" ? (
            <ValueSlider
              label="얼굴 폭"
              value={draft.faceWidth}
              min={TWIN_PARAM_RANGES.faceWidth.min}
              max={TWIN_PARAM_RANGES.faceWidth.max}
              lowLabel="갸름하게"
              highLabel="넓게"
              onSlideStart={remember}
              onChange={(faceWidth) => change({ faceWidth })}
            />
          ) : (
            <ValueSlider
              label="눈 크기"
              value={draft.eyeSize}
              min={TWIN_PARAM_RANGES.eyeSize.min}
              max={TWIN_PARAM_RANGES.eyeSize.max}
              lowLabel="작게"
              highLabel="크게"
              onSlideStart={remember}
              onChange={(eyeSize) => change({ eyeSize })}
            />
          )}
        </View>
        <View
          role="tablist"
          aria-label="꾸미기 항목"
          style={[styles.tabs, { paddingBottom: insets.bottom }]}
        >
          {TABS.map(({ key, label }) => {
            const selected = key === tab;
            return (
              <Pressable
                key={key}
                role="tab"
                aria-selected={selected}
                onPress={() => pickTab(key)}
                style={[styles.tab, selected && styles.tabOn]}
              >
                <Text style={[styles.tabLabel, selected && styles.tabLabelOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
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

const FACE = 54;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingLeft: 4,
    paddingRight: 12,
  },
  headerIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  off: { opacity: 0.5 },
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
  stage: { flex: 1, minHeight: 0, overflow: "hidden" },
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
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    justifyContent: "center",
    backgroundColor: "#fff",
    boxShadow: "0px 1px 6px rgba(0,0,0,0.1)",
  },
  compareOn: { backgroundColor: INK },
  compareLabel: { fontSize: 13, fontWeight: "700", color: INK },
  compareLabelOn: { color: "#fff" },
  panel: { borderTopWidth: 1, borderTopColor: LINE, backgroundColor: "#fff" },
  tools: { minHeight: 132, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10 },
  like: { gap: 10 },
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
  // 기본 사진의 얼굴이 원 가운데 오도록 크게 키워 위쪽을 보인다(「트윈 바꾸기」 시트와 같은 비율).
  faceImage: {
    width: FACE * 3.2,
    height: FACE * 4.3,
    marginLeft: -FACE * 1.1,
    marginTop: -FACE * 0.25,
  },
  presetName: { fontSize: 12, fontWeight: "600", color: INK },
  tabs: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: LINE,
    paddingHorizontal: 6,
  },
  tab: {
    height: 46,
    paddingHorizontal: 10,
    justifyContent: "center",
    borderTopWidth: 2,
    borderTopColor: "transparent",
  },
  tabOn: { borderTopColor: INK },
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
