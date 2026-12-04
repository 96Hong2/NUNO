import {
  isWorn,
  outfitTitle,
  refKey,
  sameOutfit,
  samplePiece,
  sameRef,
  suggestInScope,
  toggleGarment,
  type Outfit,
  type OutfitCategory,
  type OutfitPiece,
  type SavedOutfit,
  type SuggestScope,
} from "@nuno/outfit";
import { isPresetTwinKey, presetTwin, type PresetTwinKey } from "@nuno/twin";
import { categoryLabel } from "@nuno/wardrobe";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Image,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type ScrollView,
} from "react-native";
import {
  changeOutfit,
  deleteSaved,
  loadCoordi,
  onCoordiChange,
  overwriteSavedSlot,
  renameSaved,
  saveCurrentOutfit,
  showTwinOnStage,
  stepOutfit,
  takeOutfitNotice,
  todayLookOf,
  wearOutfitOnTwin,
  wearTodayLook,
  type CoordiState,
} from "../../../src/composition/outfit";
import { switchTwin } from "../../../src/composition/twin";
import { loadClosetImages, type GarmentDetail } from "../../../src/composition/wardrobe";
import { AddGarmentSheet } from "../../../src/ui/add-garment-sheet";
import { useAppToast, type ToastAction } from "../../../src/ui/app-toast";
import {
  buildCatalog,
  lookPhotoOf,
  pieceOf,
  type CatalogItem,
} from "../../../src/ui/coordi-catalog";
import { CoordiGarmentSheet, type StripTab } from "../../../src/ui/coordi-garment-sheet";
import { CoordiStage } from "../../../src/ui/coordi-stage";
import { withObject, withTopic } from "../../../src/ui/korean-particle";
import { PersonIcon } from "../../../src/ui/line-icon";
import { MyOutfitsSheet, SavedFullSheet, SavedMenuSheet } from "../../../src/ui/my-outfits-sheet";
import { MyTwinSheet } from "../../../src/ui/my-twin-sheet";
import { drawnOnStage } from "../../../src/ui/stage-config";
import { SuggestPanel } from "../../../src/ui/suggest-panel";
import { SuggestScopeSheet } from "../../../src/ui/suggest-scope-sheet";
import { TWIN_ASSETS } from "../../../src/ui/twin-assets";
import { useGenerateFlow } from "../../../src/ui/use-generate-flow";
import { useStartGarment } from "../../../src/ui/use-start-garment";

const ZOOM = { min: 1, max: 3 } as const;
const INK = "#151314";
/** 옷 칸을 올렸을 때 작은 무대 줄 높이 */
const MINI_STAGE = 80;
/** 옷 칸 시트가 무대 아래를 덮는 높이. 옷 칸을 올리면 12 */
const SHEET_OVERLAP = { normal: 20, expanded: 12 } as const;
/** 코디 탭 알림 띠의 윗변은 무대 아랫변에서 128 위, 띠 높이 44 라 아랫변은 84 위다 */
const TOAST_ABOVE_STAGE_BOTTOM = 84;
const HINT_MS = 3000;

/** 무대 기본 높이. 와이어프레임 v27 처럼 화면 높이에서 아래 옷 칸 몫을 빼고 236~308 안에 둔다. */
function stageHeight(screenHeight: number): number {
  return Math.min(308, Math.max(236, screenHeight - 536));
}
/** 처음 연 무대와 무대를 누른 뒤의 무대는 기본 높이보다 이만큼 크다(아래로 늘어난다). */
const BIG_STAGE_SCALE = 1.15;

/**
 * 누름이 끝난 뒤 부르는 속성. 누르는 동안 무대 높이가 바뀌면 웹은 click 이 다른 칸에 떨어져 단추가 눌리지 않는다.
 * 그래서 웹은 pointerup, 기기는 touchend 에서 받고 높이는 click 과 onPress 가 끝난 다음 바꾼다.
 */
function afterRelease(run: () => void) {
  const later = () => setTimeout(run, 0);
  return Platform.OS === "web" ? { onPointerUp: later } : { onTouchEnd: later };
}

/** 웹에서 휠로 옷 목록을 내리기 시작한 순간. RN 타입에는 없어 웹에서만 얹는다 */
function onWebWheel(run: () => void) {
  return Platform.OS === "web" ? { onWheel: run } : {};
}

// 「옷을 누르면 빠져요」 는 앱을 켠 뒤 처음 옷을 입힌 직후 한 번만 보인다. 기기에 적지 않는다.
let removeHintShown = false;

/** 입은 옷 가운데 무대에 그려지지 않는 옷(내 옷 액세서리 등) */
function hiddenPieces(outfit: Outfit, catalog: ReadonlyMap<string, CatalogItem>): OutfitPiece[] {
  return outfit.filter((piece) => catalog.has(refKey(piece.ref)) && !drawnOnStage(piece));
}

function hiddenMessage(pieces: OutfitPiece[], catalog: ReadonlyMap<string, CatalogItem>): string {
  const names = pieces.map((piece) => catalog.get(refKey(piece.ref))?.name ?? "").join(", ");
  return `${withTopic(names)} 미리보기에 안 보여요`;
}

// 피팅룸 「코디」: 트윈 무대 위에 옷을 바로 겹쳐 입히고 벗긴다. 서버는 「이대로 입히기」 흐름만 부른다.
export default function CoordiScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const { height: screenHeight } = useWindowDimensions();
  const baseStage = stageHeight(screenHeight);
  // 옷 목록을 누르거나 내리면 기본 높이로 줄고, 무대 어디를 눌러도 다시 커진다.
  const [bigStage, setBigStage] = useState(true);
  const fullStage = bigStage ? Math.round(baseStage * BIG_STAGE_SCALE) : baseStage;
  const { start } = useStartGarment("mine");
  const [state, setState] = useState<CoordiState | null>(null);
  const [garments, setGarments] = useState<GarmentDetail[]>([]);
  const [category, setCategory] = useState<OutfitCategory>("outer");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [tab, setTab] = useState<StripTab>("recent");
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [sheet, setSheet] = useState<"my" | "full" | "twin" | "add" | "suggest" | null>(null);
  const [menu, setMenu] = useState<SavedOutfit | null>(null);
  // 「코디 메뉴」 의 「이대로 입히기」: 그 코디를 무대에 올려 다시 읽은 뒤 무대 단추를 누른 것처럼 흐름을 연다.
  const [pendingMake, setPendingMake] = useState(false);
  // 추천 칸은 연 순간(「다시 추천」 포함)의 목록을 고정한다. 입히고 벗겨도 목록이 바뀌지 않는다.
  const [suggest, setSuggest] = useState<{
    seed: number;
    scope: SuggestScope;
    picks: CatalogItem[];
  } | null>(null);
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // 무대에 그려지지 않는 입은 옷 가운데 이미 알린 것. 같은 트윈의 직전 코디와 견줘 새로 생긴 옷만 알린다.
  const announcedHidden = useRef<{ twinKey: string; keys: Set<string>; outfit: Outfit } | null>(
    null,
  );
  const notifyRef = useRef<(message: string, actions?: ToastAction[]) => void>(() => {});
  const [hint, setHint] = useState(false);
  const [stageBottom, setStageBottom] = useState<number | null>(null);
  const stageRef = useRef<ComponentRef<typeof View>>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hintTimer.current), []);

  // 겹쳐 부른 읽기는 마지막 것만 그린다(무대 트윈이 바뀌는 사이 앞 트윈 상태가 늦게 도착해도 덮지 않게).
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    void Promise.all([loadCoordi(), loadClosetImages("mine")]).then(([next, list]) => {
      if (seq !== loadSeq.current) return;
      setState(next);
      setGarments(list);
    });
  }, []);

  // 다른 화면(옷 상세 등)이 위에 떠 있는 동안에도 변경을 듣는다. 지운 옷 그림을 낡은 상태로 다시 그리지 않게 한다.
  useEffect(() => onCoordiChange(load), [load]);
  // 룩의 「입힐 트윈 선택」 이 다른 트윈을 고르면 라우트 값 twin 으로 그 트윈 무대를 연다.
  // 값은 한 번 쓰고 비운다. 다른 탭이나 칸으로 옮기면 대표 트윈 무대로 돌아가고,
  // 무대 위로 덮는 화면(완성 룩 만들기, 옷 상세 등)을 열었다 돌아오면 그 트윈 무대 그대로다.
  const navigation = useNavigation();
  const { twin: twinParam } = useLocalSearchParams<{ twin?: string }>();
  useEffect(() => {
    if (!twinParam || !isPresetTwinKey(twinParam)) return;
    showTwinOnStage(twinParam);
    router.setParams({ twin: undefined });
    load();
  }, [twinParam, router, load]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        // 탭 묶음 (tabs) 를 담은 바깥 스택에서 맨 위가 아직 (tabs) 면 탭이나 칸을 옮긴 것이다.
        for (let nav = navigation; nav; nav = nav.getParent()) {
          const state = nav.getState();
          if (!state?.routes.some((route) => route.name === "(tabs)")) continue;
          if (state.routes[state.index]?.name === "(tabs)") showTwinOnStage(null);
          return;
        }
        showTwinOnStage(null);
      };
    }, [load, navigation]),
  );

  const catalog = useMemo(() => buildCatalog(garments), [garments]);
  const catalogMap = useMemo(() => new Map(catalog.map((item) => [item.key, item])), [catalog]);

  const generate = useGenerateFlow(state?.twinKey ?? "", state?.outfit ?? null, catalogMap);
  const startGenerate = generate.start;
  useEffect(() => {
    if (!pendingMake || !state) return;
    setPendingMake(false);
    startGenerate();
  }, [pendingMake, state, startGenerate]);

  // 옷 칸이 내려와 있으면 알림을 옷 칸 시트 바로 위, 무대 아래쪽에 띄운다.
  const notify = (message: string, actions?: ToastAction[]) =>
    toast.show(
      message,
      actions,
      !expanded && stageBottom !== null
        ? { bottom: screenHeight - (stageBottom - TOAST_ABOVE_STAGE_BOTTOM) }
        : undefined,
    );

  notifyRef.current = notify;

  // 홈 추천 코디 카드가 남긴 알림은 무대 자리를 잰 뒤 무대 아래에 띄운다.
  useFocusEffect(
    useCallback(() => {
      if (stageBottom === null) return;
      const notice = takeOutfitNotice();
      if (!notice) return;
      notify(notice.message, [
        {
          label: "되돌리기",
          onPress: () => void changeOutfit(notice.before, { twinKey: notice.twinKey }),
        },
      ]);
      // notify 는 렌더마다 새로 만든다. 무대 자리가 정해질 때만 다시 본다.
    }, [stageBottom]),
  );

  // 화면에 들어올 때는 직전 코디를 빈 코디로 본다.
  useFocusEffect(
    useCallback(() => {
      announcedHidden.current = null;
    }, []),
  );

  // 입은 옷 가운데 무대에 안 보이는 옷이 새로 생긴 순간 맨 앞 알림을 한 번 띄운다.
  // 옷 목록 입히기, 「내 코디」, 이전 코디와 다음 코디, 「되돌리기」, 다른 화면의 「트윈에 입혀 보기」 가 모두 이 길을 지난다.
  useEffect(() => {
    if (!state) return;
    const hidden = hiddenPieces(state.outfit, catalogMap);
    const last = announcedHidden.current;
    const before = last && last.twinKey === state.twinKey ? last : null;
    const known = before ? before.keys : new Set<string>();
    announcedHidden.current = {
      twinKey: state.twinKey,
      keys: new Set(hidden.map((piece) => refKey(piece.ref))),
      outfit: state.outfit,
    };
    const fresh = hidden.filter((piece) => !known.has(refKey(piece.ref)));
    if (fresh.length === 0) return;
    // 화면 안에서 코디가 바뀐 때는 「되돌리기」 로 바꾸기 전 코디를 다시 입힌다.
    const twin = state.twinKey;
    notifyRef.current(
      hiddenMessage(fresh, catalogMap),
      before
        ? [
            {
              label: "되돌리기",
              onPress: () => void changeOutfit(before.outfit, { twinKey: twin }),
            },
          ]
        : [],
    );
  }, [state, catalogMap]);

  const measureStage = () =>
    stageRef.current?.measureInWindow((_x, y, _width, height) => setStageBottom(y + height));

  // 손잡이: 누르거나 위로 끌면 옷 칸이 올라오고, 아래로 끌면 내려온다.
  const handle = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy < -14) setExpanded(true);
        else if (gesture.dy > 14) setExpanded(false);
        else setExpanded((value) => !value);
      },
    }),
  ).current;

  // 확대한 무대는 한 손가락으로 옮기고, 두 손가락 벌리기로 키운다.
  const gesture = useRef({ startPan: { x: 0, y: 0 }, startZoom: 1, startDistance: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const distance = (event: GestureResponderEvent) => {
    const [a, b] = event.nativeEvent.touches;
    return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
  };
  const stagePan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (event, g) =>
        event.nativeEvent.touches.length === 2 ||
        (zoomRef.current > 1 && Math.abs(g.dx) + Math.abs(g.dy) > 4),
      onPanResponderGrant: (event) => {
        gesture.current = {
          startPan: panRef.current,
          startZoom: zoomRef.current,
          startDistance: distance(event),
        };
      },
      onPanResponderMove: (event, g) => {
        const now = distance(event);
        if (now > 0 && gesture.current.startDistance > 0) {
          const next = (gesture.current.startZoom * now) / gesture.current.startDistance;
          const clamped = Math.min(ZOOM.max, Math.max(ZOOM.min, next));
          setZoom(clamped);
          if (clamped === ZOOM.min) setPan({ x: 0, y: 0 });
          return;
        }
        if (zoomRef.current > 1) {
          setPan({ x: gesture.current.startPan.x + g.dx, y: gesture.current.startPan.y + g.dy });
        }
      },
    }),
  ).current;

  if (!state) {
    return (
      <View style={styles.screen}>
        {/* 화면 읽기 프로그램용 칸 제목. 피팅룸 칸마다 본문 첫 제목이 칸 이름이다. */}
        <Text role="heading" aria-level={2} style={styles.hiddenHeading}>
          코디
        </Text>
      </View>
    );
  }
  const twinKey = state.twinKey as PresetTwinKey;
  const outfit = state.outfit;
  const shortOf = (piece: OutfitPiece) => catalogMap.get(refKey(piece.ref))?.shortName ?? "";
  // 알림 「되돌리기」 는 알림을 띄운 트윈이 지금 트윈일 때만 바꾸기 전 코디를 다시 입힌다.
  const restore = (before: Outfit): ToastAction => ({
    label: "되돌리기",
    onPress: () => void changeOutfit(before, { twinKey }),
  });
  const withRestore = (message: string) => (before: Outfit | null) => {
    if (before) notify(message, [restore(before)]);
  };

  const showRemoveHint = () => {
    removeHintShown = true;
    // 안내는 알림 띠와 같은 높이에 뜬다. 앞서 띄운 알림은 걷어 안내가 가려지지 않게 한다.
    toast.hide();
    setHint(true);
    clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(false), HINT_MS);
  };

  const wear = (item: CatalogItem) => {
    const next = toggleGarment(outfit, pieceOf(item));
    // 무대에 옷 그림이 겹쳐 보일 때만 「옷을 누르면 빠져요」 를 띄운다. 착장 사진이면 옷을 누를 수 없다.
    const firstWear =
      !removeHintShown &&
      !expanded &&
      next.length > outfit.length &&
      !lookPhotoOf(twinKey, next) &&
      drawnOnStage(pieceOf(item));
    void changeOutfit((current) => toggleGarment(current, pieceOf(item))).then(() => {
      if (firstWear) showRemoveHint();
    });
  };

  const clear = () => {
    if (outfit.length === 0) return;
    void changeOutfit([]).then(withRestore("옷을 모두 비웠어요"));
  };

  const step = (direction: "undo" | "redo") =>
    void stepOutfit(direction).then((done) => {
      if (!done) notify(direction === "undo" ? "이전 코디가 없어요" : "다음 코디가 없어요");
    });

  const takeOff = (piece: OutfitPiece) =>
    void changeOutfit((current) => current.filter((item) => !sameRef(item.ref, piece.ref))).then(
      withRestore(`${withObject(categoryLabel(piece.category))} 벗었어요`),
    );

  // 안 보이는 옷이 새로 생기면 「코디로 바꿨어요」 대신 그 알림에 「되돌리기」 를 달아 하나로 띄운다.
  const pickOutfit = (next: Outfit, title: string) => {
    if (sameOutfit(next, outfit)) return;
    const was = new Set(hiddenPieces(outfit, catalogMap).map((piece) => refKey(piece.ref)));
    const hiddenNext = hiddenPieces(next, catalogMap);
    const fresh = hiddenNext.filter((piece) => !was.has(refKey(piece.ref)));
    announcedHidden.current = {
      twinKey,
      keys: new Set(hiddenNext.map((piece) => refKey(piece.ref))),
      outfit: next,
    };
    void changeOutfit(next).then(
      withRestore(fresh.length > 0 ? hiddenMessage(fresh, catalogMap) : `${title} 코디로 바꿨어요`),
    );
  };

  const save = () =>
    void saveCurrentOutfit().then((result) => {
      if (result.kind === "empty") notify("옷을 입힌 뒤 담을 수 있어요");
      else if (result.kind === "full") {
        toast.hide();
        setSheet("full");
      } else notify(`내 코디에 저장했어요 ${result.count}/5`);
    });

  // 무대가 대표가 아닌 트윈이면, 무대 트윈을 눌러도 대표로 바꾼다.
  const pickTwin = (key: PresetTwinKey) => {
    setSheet(null);
    if (key === twinKey && key === state.representative) return;
    toast.hide();
    void switchTwin(key).then(load);
  };

  // 「코디 추천」 시트에서 고른 범위에서 고른다. 고를 옷이 없으면 칸을 열지 않고 시트 위 맨 앞 층에 알린다.
  // 범위에 옷이 아예 없으면 「옷 추가」 를 붙이고, 후보를 모두 입고 있으면 알림만 띄운다.
  const openSuggest = (scope: SuggestScope, seed: number) => {
    const result = suggestInScope(catalog, scope, outfit, seed);
    if (result.kind !== "picks") {
      setSuggest(null);
      if (result.kind === "noCandidates") {
        notify(scope === "mine" ? "추천할 내 옷이 없어요" : "추천할 옷이 없어요", [
          { label: "옷 추가", onPress: () => setSheet("add") },
        ]);
      } else {
        notify(scope === "mine" ? "더 추천할 내 옷이 없어요" : "더 추천할 옷이 없어요");
      }
      return;
    }
    setSheet(null);
    setSuggest({ seed, scope, picks: result.picks });
    // 옷 목록을 내린 채 열어도 칸이 화면 안에서 열리게 맨 위로 올린다.
    listRef.current?.scrollTo({ y: 0, animated: false });
  };
  // 고정한 추천 목록에서 그사이 지운 옷은 빼고 그린다. 모두 지워졌으면 칸을 닫는다.
  const livePicks = (suggest?.picks ?? [])
    .map((item) => catalogMap.get(item.key))
    .filter((item): item is CatalogItem => Boolean(item));
  const suggestOpen = suggest !== null && livePicks.length > 0;
  const look = todayLookOf(twinKey);
  const today = look
    ? {
        outfit: look.items.map(samplePiece),
        title: outfitTitle(look.items.map(samplePiece), shortOf),
      }
    : null;

  return (
    <View style={styles.screen}>
      {/* 화면 읽기 프로그램용 칸 제목. 피팅룸 칸마다 본문 첫 제목이 칸 이름이다. */}
      <Text role="heading" aria-level={2} style={styles.hiddenHeading}>
        코디
      </Text>
      <View
        ref={stageRef}
        testID="coordi-stage"
        onLayout={measureStage}
        style={[styles.stageWrap, { height: expanded ? MINI_STAGE : fullStage }]}
        {...stagePan.panHandlers}
        {...afterRelease(() => setBigStage(true))}
      >
        {/* 옷 칸을 올리면 트윈은 기본 높이 무대 크기로 두고 작은 무대 줄이 얼굴과 어깨만 보인다. */}
        <View
          style={[
            styles.stageInner,
            {
              height: expanded ? baseStage : fullStage,
              transform: [{ translateX: pan.x }, { translateY: pan.y }, { scale: zoom }],
            },
          ]}
        >
          <CoordiStage
            twinKey={twinKey}
            outfit={outfit}
            catalog={catalogMap}
            twinParams={state.twinParams}
            onTapPiece={expanded || zoom > 1 ? undefined : takeOff}
          />
        </View>

        {expanded ? (
          <>
            <View style={styles.miniLeft}>{generate.compactButton}</View>
            <Pressable
              role="button"
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => setExpanded(false)}
              style={[styles.pill, styles.miniRight]}
            >
              <Text style={styles.pillLabelStrong}>트윈 크게 보기</Text>
              <View aria-hidden style={styles.chevronBox}>
                <View style={styles.chevron} />
              </View>
            </Pressable>
          </>
        ) : (
          <>
            <View style={styles.leftTop}>
              <Pressable
                role="button"
                aria-label={`${presetTwin(twinKey).name}, 트윈 메뉴 열기`}
                onPress={() => setSheet("twin")}
                style={styles.face}
              >
                <View style={styles.faceClip}>
                  <Image source={TWIN_ASSETS[twinKey].base} style={styles.faceImage} />
                </View>
                <View style={styles.faceBadge}>
                  <Text style={styles.faceBadgeLabel}>⇄</Text>
                </View>
              </Pressable>
              <Pressable
                role="button"
                aria-label={outfit.length > 0 ? "옷 비우기" : "입은 옷이 없어요"}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={clear}
                style={[styles.pill, outfit.length === 0 && styles.dim]}
              >
                <View aria-hidden style={styles.icon16}>
                  <View style={styles.icon16Scale}>
                    <PersonIcon color={INK} />
                  </View>
                </View>
                <Text style={styles.pillLabel}>옷 비우기</Text>
              </Pressable>
            </View>
            <Pressable role="button" onPress={() => setSheet("my")} style={styles.myButton}>
              <View style={styles.round}>
                <View aria-hidden style={styles.bookmark}>
                  <View style={styles.bookmarkNotch} />
                </View>
              </View>
              <Text style={styles.myLabel}>내 코디</Text>
            </Pressable>
            {hint ? (
              <View pointerEvents="none" style={styles.hint}>
                <Text style={styles.hintLabel}>입은 옷을 누르면 벗을 수 있어요</Text>
              </View>
            ) : null}
            <Pressable
              role="button"
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => setSheet("suggest")}
              style={[styles.pill, styles.leftBottom]}
            >
              <View aria-hidden style={styles.bulb}>
                <View style={styles.bulbGlass} />
                <View style={styles.bulbBase} />
              </View>
              <Text style={styles.pillLabelStrong}>코디 추천</Text>
            </Pressable>
            {generate.button}
          </>
        )}
      </View>

      <View
        style={[
          styles.sheet,
          { marginTop: -(expanded ? SHEET_OVERLAP.expanded : SHEET_OVERLAP.normal) },
        ]}
      >
        <View
          role="button"
          aria-label={expanded ? "옷 목록 내리고 트윈 크게 보기" : "옷 목록 크게 올리기"}
          style={styles.handleArea}
          {...handle.panHandlers}
        >
          <View style={styles.handle} />
        </View>
        <View
          style={styles.flex}
          {...afterRelease(() => setBigStage(false))}
          {...onWebWheel(() => setBigStage(false))}
        >
          <CoordiGarmentSheet
            twinKey={twinKey}
            outfit={outfit}
            catalog={catalog}
            catalogMap={catalogMap}
            recents={state.recents}
            category={category}
            onCategory={setCategory}
            favoriteOnly={favoriteOnly}
            onFavoriteOnly={setFavoriteOnly}
            canUndo={state.canUndo}
            canRedo={state.canRedo}
            onStep={step}
            showStrip={!expanded && !suggestOpen}
            tab={tab}
            onTab={setTab}
            onWear={wear}
            onDetail={(item) =>
              item.ref.kind === "garment" && router.push(`/garment/${item.ref.id}`)
            }
            onAdd={() => setSheet("add")}
            onPickOutfit={pickOutfit}
            listRef={listRef}
            onListDrag={() => setBigStage(false)}
            suggestion={
              suggest !== null && suggestOpen ? (
                <SuggestPanel
                  picks={livePicks}
                  scope={suggest.scope}
                  isWorn={(item) => isWorn(outfit, item.ref)}
                  onWear={wear}
                  onDetail={(item) =>
                    item.ref.kind === "garment" && router.push(`/garment/${item.ref.id}`)
                  }
                  onRetry={() => openSuggest(suggest.scope, suggest.seed + 1)}
                  onClose={() => setSuggest(null)}
                />
              ) : null
            }
          />
        </View>
      </View>

      <SuggestScopeSheet
        visible={sheet === "suggest"}
        onPick={(scope) => openSuggest(scope, 0)}
        onClose={() => setSheet(null)}
      />

      <MyOutfitsSheet
        visible={sheet === "my"}
        twinKey={twinKey}
        saved={state.saved}
        catalog={catalogMap}
        today={today}
        onClose={() => setSheet(null)}
        onSave={save}
        onLoad={(saved) => {
          setSheet(null);
          void changeOutfit(saved.outfit, { remember: false });
        }}
        onToday={() => {
          setSheet(null);
          void wearTodayLook();
        }}
        onMenu={setMenu}
      />
      <SavedFullSheet
        visible={sheet === "full"}
        saved={state.saved}
        catalog={catalogMap}
        onClose={() => setSheet("my")}
        onOverwrite={(slot) =>
          void overwriteSavedSlot(slot).then(() => {
            setSheet("my");
            notify("이 칸에 덮어썼어요");
          })
        }
      />
      <SavedMenuSheet
        saved={menu}
        currentTwin={twinKey}
        onClose={() => setMenu(null)}
        onRename={(title) => {
          if (!menu) return;
          void renameSaved(menu.id, title).then(() => {
            setMenu(null);
            notify("이름을 바꿨어요");
          });
        }}
        onWearOnTwin={(key) => {
          if (!menu) return;
          setMenu(null);
          setSheet(null);
          void wearOutfitOnTwin(key, menu.outfit).then(
            () => notify(`${presetTwin(key).name}에게 입혔어요`),
            () => notify("다른 트윈에 입히지 못했어요. 잠시 후 다시 시도해 주세요"),
          );
        }}
        onGenerate={
          generate.available
            ? () => {
                if (!menu) return;
                setMenu(null);
                setSheet(null);
                // 만드는 중이거나 저장하지 않은 결과가 있으면 무대 코디를 바꾸지 않고 그 결과부터 보게 한다.
                if (generate.hasPendingJob) {
                  notify("만든 완성 룩을 먼저 확인해 주세요");
                  return;
                }
                void changeOutfit(menu.outfit, { remember: false })
                  .then(() => loadCoordi())
                  .then((next) => {
                    setState(next);
                    setPendingMake(true);
                  });
              }
            : null
        }
        onDelete={() => {
          if (!menu) return;
          void deleteSaved(menu.id).then(() => {
            setMenu(null);
            notify("코디를 삭제했어요");
          });
        }}
      />
      <MyTwinSheet
        visible={sheet === "twin"}
        current={twinKey}
        representative={state.representative}
        onPick={pickTwin}
        onEdit={() => {
          setSheet(null);
          router.push({ pathname: "/twin/edit", params: { twin: twinKey } });
        }}
        onClose={() => setSheet(null)}
      />
      <AddGarmentSheet
        visible={sheet === "add"}
        counts={null}
        onClose={() => setSheet(null)}
        onPick={(method) => {
          setSheet(null);
          if (method === "camera")
            router.push({ pathname: "/garment/new/shoot", params: { from: "mine" } });
          else void start(method);
        }}
      />
      {generate.sheets}
    </View>
  );
}

const PILL_BG = "rgba(255,255,255,0.92)";

// 자리와 크기는 와이어프레임 v27 코디 무대(390x844 기준 무대 308)를 따른다.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  flex: { flex: 1 },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  stageWrap: { overflow: "hidden" },
  stageInner: { width: "100%" },
  leftTop: { position: "absolute", top: 12, left: 16, gap: 12, alignItems: "flex-start" },
  face: { width: 48, height: 48 },
  faceClip: {
    flex: 1,
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "#EFEDEA",
  },
  // 기본 사진(900x1205)에서 얼굴(가로 0.49, 세로 0.12)이 동그라미 가운데에 오게 키워 옮긴다.
  faceImage: { position: "absolute", width: 220, height: 295, left: -86, top: -13 },
  faceBadge: {
    position: "absolute",
    left: 32,
    top: 32,
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: "#fff",
    backgroundColor: INK,
  },
  faceBadgeLabel: { color: "#fff", fontSize: 10, lineHeight: 12 },
  pill: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: PILL_BG,
  },
  pillLabel: { fontSize: 13, fontWeight: "500", color: INK },
  pillLabelStrong: { fontSize: 13, fontWeight: "600", color: INK },
  dim: { opacity: 0.38 },
  icon16: { width: 16, height: 16, overflow: "hidden" },
  icon16Scale: { width: 24, height: 24, margin: -4, transform: [{ scale: 16 / 24 }] },
  myButton: {
    position: "absolute",
    top: 12,
    right: 16,
    width: 48,
    alignItems: "center",
    gap: 4,
  },
  round: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: PILL_BG,
  },
  myLabel: {
    width: 80,
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    color: INK,
  },
  // 책갈피 22: 선 1.75 의 세로 사각형과 아래 가운데 V 홈
  bookmark: {
    width: 14,
    height: 18,
    borderWidth: 1.75,
    borderBottomWidth: 0,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    borderColor: INK,
    overflow: "hidden",
  },
  bookmarkNotch: {
    position: "absolute",
    left: 1.5,
    bottom: -6,
    width: 8,
    height: 8,
    borderTopWidth: 1.75,
    borderLeftWidth: 1.75,
    borderColor: INK,
    backgroundColor: PILL_BG,
    transform: [{ rotate: "45deg" }],
  },
  // 전구 16: 동그란 유리와 아래 받침
  bulb: { width: 16, height: 16, alignItems: "center" },
  bulbGlass: { width: 11, height: 11, borderRadius: 5.5, borderWidth: 1.75, borderColor: INK },
  bulbBase: { width: 6, height: 3, marginTop: 1, borderRadius: 1, backgroundColor: INK },
  // 옷 칸 시트가 무대 아래를 20 만큼 덮으므로 무대 아래 알약은 아랫변을 무대 끝에서 32 위에 둔다.
  leftBottom: { position: "absolute", left: 16, bottom: 32 },
  hint: {
    position: "absolute",
    alignSelf: "center",
    bottom: 80,
    height: 32,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(21,19,20,0.8)",
  },
  hintLabel: { color: "#fff", fontSize: 13, fontWeight: "500" },
  miniLeft: { position: "absolute", left: 16, top: 16 },
  miniRight: { position: "absolute", right: 16, top: 16 },
  chevronBox: { width: 16, height: 16, alignItems: "center", justifyContent: "center" },
  chevron: {
    width: 7,
    height: 7,
    marginTop: -4,
    borderRightWidth: 1.75,
    borderBottomWidth: 1.75,
    borderColor: INK,
    transform: [{ rotate: "45deg" }],
  },
  sheet: {
    flex: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: "#fff",
    boxShadow: "0px -2px 12px rgba(21,19,20,0.06)",
  },
  handleArea: { height: 21, alignItems: "center", paddingTop: 8 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: "rgba(21,19,20,0.2)" },
});
