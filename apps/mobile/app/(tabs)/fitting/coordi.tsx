import {
  isWorn,
  outfitTitle,
  refKey,
  sameArrangement,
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
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PointerEvent,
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
import { joinedChallenge, type JoinedChallenge } from "../../../src/composition/challenge";
import { switchTwin } from "../../../src/composition/twin";
import { loadClosetImages, type GarmentDetail } from "../../../src/composition/wardrobe";
import { AddGarmentSheet } from "../../../src/ui/add-garment-sheet";
import { useAppToast, type ToastAction } from "../../../src/ui/app-toast";
import { ChallengeChip } from "../../../src/ui/challenge-card";
import { buildCatalog, pieceOf, type CatalogItem } from "../../../src/ui/coordi-catalog";
import {
  CoordiGarmentSheet,
  type SheetSnap,
  type StripTab,
} from "../../../src/ui/coordi-garment-sheet";
import { CoordiStage, STAGE_TAP, type PersonBox } from "../../../src/ui/coordi-stage";
import { withObject, withTopic } from "../../../src/ui/korean-particle";
import { MyOutfitsSheet, SavedFullSheet, SavedMenuSheet } from "../../../src/ui/my-outfits-sheet";
import { MyTwinSheet } from "../../../src/ui/my-twin-sheet";
import { drawnOnStage, STAGE_PINK } from "../../../src/ui/stage-config";
import { SuggestPanel } from "../../../src/ui/suggest-panel";
import { SuggestScopeSheet } from "../../../src/ui/suggest-scope-sheet";
import { useGenerateFlow } from "../../../src/ui/use-generate-flow";
import { useStartGarment } from "../../../src/ui/use-start-garment";
import { TwinFace } from "../../../src/ui/twin-face";
import { FIXED_BOX_FONT_SCALE } from "../../../src/ui/font-scale";
import { Text } from "../../../src/ui/text";

const ZOOM = { min: 1, max: 3 } as const;

/** 그림 층의 크기와, 그 안 트윈 사람 자리(층 안 픽셀). 사람 자리를 아직 모르면 null */
type PanFrame = { width: number; height: number; person: PersonBox | null };

/** 키운 트윈의 옆 끝이 무대 안쪽으로 들어올 수 있는 몫(무대 폭 대비) */
const SIDE_ROOM = 0.25;

/**
 * 확대한 그림 층을 옮길 수 있는 범위로 옮김 값을 묶는다. 층은 옮긴 뒤 가운데를 축으로 키운다.
 * 층 가장자리가 무대 안쪽으로 들어오지 않는 범위(키워 넘친 몫의 절반)와, 트윈 사람이 무대에서 벗어나지 않는 범위를 함께 건다.
 * 사람은 사진 가운데 좁은 띠라 층 범위만 걸면 크게 키웠을 때 사람이 무대 밖으로 다 나간다.
 * 위아래로는 키운 사람이 무대보다 크면 무대를 덮은 채로만, 작으면 무대 안에서만 옮긴다.
 * 옆으로는 사람의 옆 끝이 적어도 SIDE_ROOM 까지 안쪽으로 들어온다. 키운 사람 폭이 무대 폭과 비슷할 때 손에 든 가방을 안쪽에서 보게 한다.
 */
function clampPan(
  pan: { x: number; y: number },
  zoom: number,
  frame: PanFrame,
): { x: number; y: number } {
  if (zoom <= ZOOM.min) return { x: 0, y: 0 };
  const limit = (value: number, extent: number, room: number, start?: number, length?: number) => {
    const edge = Math.max(0, ((zoom - 1) * extent) / 2);
    let lo = -edge;
    let hi = edge;
    if (start !== undefined && length !== undefined && length > 0) {
      // 옮김 p 일 때 키운 사람의 무대 안 시작 = extent/2 + p + zoom*(start - extent/2)
      const base = extent / 2 + zoom * (start - extent / 2);
      const scaled = zoom * length;
      const personLo = Math.min(0, (1 - room) * extent - scaled) - base;
      const personHi = Math.max(extent - scaled, room * extent) - base;
      if (Math.max(lo, personLo) <= Math.min(hi, personHi)) {
        lo = Math.max(lo, personLo);
        hi = Math.min(hi, personHi);
      } else {
        lo = personLo;
        hi = personHi;
      }
    }
    return Math.min(hi, Math.max(lo, value)) || 0;
  };
  const { person } = frame;
  return {
    x: limit(pan.x, frame.width, SIDE_ROOM, person?.left, person?.width),
    y: limit(pan.y, frame.height, 0, person?.top, person?.height),
  };
}
const INK = "#171517";
/** 시트가 무대 아래를 덮는 높이. 목록 전체 상태의 무대 띠 아래는 8 만 덮는다 */
const SHEET_OVERLAP = { stage: 20, band: 8 } as const;
/** 기본 상태 시트 높이: 손잡이, 분류 칩 한 줄, 옷 카드 한 줄, 하단 탭 얼굴이 솟은 몫 */
const PEEK_SHEET = 170;
/** 목록 전체 상태의 무대 띠 높이 */
const BAND = 72;
/** 무대 바닥 도구 줄 높이와 무대 아랫변에서 도구 줄 아랫변까지. 트윈 그림은 도구 줄 위에서 끝난다 */
const TOOLS = { height: 48, bottom: 28 } as const;
/** 피팅룸 칸 줄과 하단 탭 높이. 화면 크기를 재기 전 첫 그림에만 쓴다 */
const CHROME_GUESS = 44 + 90;
/** 코디 탭 알림 띠의 아랫변은 무대 아랫변에서 84 위, 도구 줄 바로 위다 */
const TOAST_ABOVE_STAGE_BOTTOM = 84;

/** 옷 고르기 시트에서 목록 위에 붙는 손잡이, 분류 칩, 「전체, 즐겨찾기」 줄 높이와, 아래 하단 탭 얼굴이 솟은 몫 */
const HALF_HEAD = 23 + 36 + 44;
const HALF_FOOT = 24;

/**
 * 시트 단계마다 무대 높이. 무대 = 본문 − 시트 + 시트가 덮는 몫.
 * minSheet 를 주면 옷 고르기 시트가 그 높이보다 낮아지지 않는다(추천 칸이 다 보이게).
 */
function stageHeightOf(snap: SheetSnap, body: number, minSheet = 0): number {
  if (snap === "full") return BAND + SHEET_OVERLAP.band;
  const sheet = snap === "peek" ? PEEK_SHEET : Math.max(Math.round(body / 2), minSheet);
  return Math.max(BAND + SHEET_OVERLAP.band, body - sheet + SHEET_OVERLAP.stage);
}

/**
 * 무대 빈 자리를 짧게 한 손가락으로 누르고 뗐을 때만 run 을 부른다. 끌기, 두 손가락 확대, 길게 누르기는 무시한다.
 * 누르는 동안 무대 높이가 바뀌면 웹은 click 이 다른 칸에 떨어지므로, 높이는 click 과 onPress 가 끝난 다음 바꾼다.
 */
function useStageTap(run: () => void) {
  const start = useRef<{ x: number; y: number; at: number; multi: boolean } | null>(null);
  const runRef = useRef(run);
  runRef.current = run;
  const begin = (x: number, y: number, fingers: number) => {
    start.current = { x, y, at: Date.now(), multi: fingers > 1 };
  };
  const move = (fingers: number) => {
    if (start.current && fingers > 1) start.current.multi = true;
  };
  const end = (x: number, y: number) => {
    const from = start.current;
    start.current = null;
    if (!from || from.multi) return;
    if (Date.now() - from.at > STAGE_TAP.ms) return;
    if (Math.hypot(x - from.x, y - from.y) > STAGE_TAP.distance) return;
    setTimeout(() => runRef.current(), 0);
  };
  if (Platform.OS === "web") {
    return {
      onPointerDown: (event: PointerEvent) =>
        begin(
          event.nativeEvent.pageX,
          event.nativeEvent.pageY,
          event.nativeEvent.isPrimary ? 1 : 2,
        ),
      onPointerUp: (event: PointerEvent) => end(event.nativeEvent.pageX, event.nativeEvent.pageY),
    };
  }
  return {
    onTouchStart: (event: GestureResponderEvent) =>
      begin(event.nativeEvent.pageX, event.nativeEvent.pageY, event.nativeEvent.touches.length),
    onTouchMove: (event: GestureResponderEvent) => move(event.nativeEvent.touches.length),
    onTouchEnd: (event: GestureResponderEvent) =>
      end(event.nativeEvent.pageX, event.nativeEvent.pageY),
  };
}

/** 입은 옷 가운데 무대에 그려지지 않는 옷(내 옷 액세서리 등) */
function hiddenPieces(outfit: Outfit, catalog: ReadonlyMap<string, CatalogItem>): OutfitPiece[] {
  return outfit.filter((piece) => catalog.has(refKey(piece.ref)) && !drawnOnStage(piece, catalog));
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
  // 시트 단계: 기본(peek), 옷 고르기(half), 목록 전체(full). 무대는 남는 높이를 모두 쓴다.
  const [snap, setSnap] = useState<SheetSnap>("peek");
  const [body, setBody] = useState(screenHeight - CHROME_GUESS);
  const [suggestHeight, setSuggestHeight] = useState(0);
  const { start } = useStartGarment("mine");
  const [state, setState] = useState<CoordiState | null>(null);
  const [garments, setGarments] = useState<GarmentDetail[]>([]);
  const [category, setCategory] = useState<OutfitCategory>("outer");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [tab, setTab] = useState<StripTab>("reco");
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
  const [stageBottom, setStageBottom] = useState<number | null>(null);
  const stageRef = useRef<ComponentRef<typeof View>>(null);
  // 웹은 같은 크기의 칸을 다시 그리면 onLayout 을 다시 부르지 않는다. 읽는 중 화면과 무대 화면 둘 다 잰다.
  const onScreenLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height);
    if (next > 0) setBody(next);
  };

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

  // 무대가 보이면 알림을 무대 도구 줄 바로 위에 띄운다.
  const notify = (message: string, actions?: ToastAction[]) =>
    toast.show(
      message,
      actions,
      snap !== "full" && stageBottom !== null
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

  // 「참여하기」 로 들어온 동안 무대 왼쪽 위에 챌린지 칩을 붙인다. 화면에 들어올 때마다 다시 본다.
  const [challenge, setChallenge] = useState<JoinedChallenge | null>(null);
  useFocusEffect(
    useCallback(() => {
      void joinedChallenge().then(setChallenge, () => setChallenge(null));
    }, []),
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

  // 손잡이: 위로 끌면 한 단계 올라가고 아래로 끌면 한 단계 내려온다.
  // 누르면 기본과 옷 고르기는 한 단계 올라가고, 목록 전체는 옷 고르기로 내려온다. 기본으로는 무대를 눌러 돌아간다.
  // 웹 PanResponder 는 마우스 끌기 거리를 놓쳐 누름과 끌기를 손가락이 닿은 자리와 뗀 자리로 직접 가른다.
  const gripStart = useRef<number | null>(null);
  const gripEnd = (pageY: number) => {
    const from = gripStart.current;
    gripStart.current = null;
    if (from === null) return;
    const dy = pageY - from;
    if (dy < -14) setSnap((value) => (value === "peek" ? "half" : "full"));
    else if (dy > 14) setSnap((value) => (value === "full" ? "half" : "peek"));
    else setSnap((value) => (value === "half" ? "full" : "half"));
  };
  const gripProps =
    Platform.OS === "web"
      ? {
          onPointerDown: (event: PointerEvent) => {
            // 손가락이 손잡이 밖으로 나가도 뗀 자리를 받도록 포인터를 붙잡는다(웹 전용 DOM 기능).
            const native = event.nativeEvent as unknown as {
              target?: { setPointerCapture?: (id: number) => void };
            };
            native.target?.setPointerCapture?.(event.nativeEvent.pointerId);
            gripStart.current = event.nativeEvent.pageY;
          },
          onPointerUp: (event: PointerEvent) => gripEnd(event.nativeEvent.pageY),
        }
      : {
          onTouchStart: (event: GestureResponderEvent) => {
            gripStart.current = event.nativeEvent.pageY;
          },
          onTouchEnd: (event: GestureResponderEvent) => gripEnd(event.nativeEvent.pageY),
        };

  // 무대 높이가 바뀌면(기본으로 내리거나 목록 전체로 올리면) 확대와 옮김을 처음으로 되돌린다.
  // 기본으로 내리면 「즐겨찾기」 거르기도 푼다. 기본 상태 옷 줄에는 거르기 표시가 없다.
  useEffect(() => {
    if (snap === "half") return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (snap === "peek") setFavoriteOnly(false);
  }, [snap]);

  // 옷 고르기 상태에서 무대 빈 자리를 짧게 누르면 기본으로 내린다. 무대 옷을 눌러 벗긴 때는 내리지 않는다.
  const pieceTapped = useRef(false);
  const stageTap = useStageTap(() => {
    if (pieceTapped.current) {
      pieceTapped.current = false;
      return;
    }
    if (zoomRef.current > 1) return;
    setSnap("peek");
  });

  // 확대한 무대는 한 손가락으로 옮기고, 두 손가락 벌리기로 키운다.
  const gesture = useRef({ startPan: { x: 0, y: 0 }, startZoom: 1, startDistance: 0 });
  // 그림 층의 폭과 높이, 그 안 트윈 사람 자리. 옮김 범위를 계산하는 데 쓴다. 높이는 렌더마다 figureH 로 채운다.
  const [stageWidth, setStageWidth] = useState(0);
  const figureSize = useRef<PanFrame>({ width: 0, height: 0, person: null });
  const [personBox, setPersonBox] = useState<PersonBox | null>(null);
  // 이번 손가락이 무대를 끌거나 키웠는지. 그랬으면 손을 뗄 때 그 아래 옷을 누른 것으로 보지 않는다.
  // 웹은 손을 뗀 뒤에 click 이 오므로 표시는 다음 손가락이 닿을 때 지운다.
  const stageDragged = useRef(false);
  const stageTouchStart = {
    onTouchStart: (event: GestureResponderEvent) => {
      if (event.nativeEvent.touches.length <= 1) stageDragged.current = false;
    },
    onPointerDown: (event: PointerEvent) => {
      if (event.nativeEvent.isPrimary) stageDragged.current = false;
    },
  };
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
        stageDragged.current = true;
        gesture.current = {
          startPan: clampPan(panRef.current, zoomRef.current, figureSize.current),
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
          // 줄이면 옮길 수 있는 범위도 줄어든다. 지금 옮김 값을 새 배율의 범위로 다시 묶는다.
          setPan(clampPan(panRef.current, clamped, figureSize.current));
          return;
        }
        if (zoomRef.current > 1) {
          const next = {
            x: gesture.current.startPan.x + g.dx,
            y: gesture.current.startPan.y + g.dy,
          };
          setPan(clampPan(next, zoomRef.current, figureSize.current));
        }
      },
    }),
  ).current;

  if (!state) {
    return (
      <View style={styles.screen} onLayout={onScreenLayout}>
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

  const wear = (item: CatalogItem) => {
    void changeOutfit((current) => toggleGarment(current, pieceOf(item)));
    // 기본 상태에서 옷 카드를 누르면 옷 고르기로 올라온다.
    if (snap === "peek") setSnap("half");
  };

  const clear = () => {
    if (outfit.length === 0) return;
    void changeOutfit([]).then(withRestore("옷을 모두 비웠어요"));
  };

  const step = (direction: "undo" | "redo") =>
    void stepOutfit(direction).then((done) => {
      if (!done) notify(direction === "undo" ? "이전 코디가 없어요" : "다음 코디가 없어요");
    });

  const takeOff = (piece: OutfitPiece) => {
    // 무대 옷을 눌러 벗길 때는 시트를 접지 않는다.
    if (snap === "half") pieceTapped.current = true;
    takeOffPiece(piece);
  };
  const takeOffPiece = (piece: OutfitPiece) =>
    void changeOutfit((current) => current.filter((item) => !sameRef(item.ref, piece.ref))).then(
      withRestore(`${withObject(categoryLabel(piece.category))} 벗었어요`),
    );

  // 안 보이는 옷이 새로 생기면 「코디로 바꿨어요」 대신 그 알림에 「되돌리기」 를 달아 하나로 띄운다.
  const pickOutfit = (next: Outfit, title: string) => {
    if (sameArrangement(next, outfit)) return;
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

  // 「옷 조정」 화면. 입은 옷이 무대에 하나도 없으면 열지 않는다.
  const adjust = () => {
    if (!outfit.some((piece) => drawnOnStage(piece, catalogMap))) {
      notify("옷을 입힌 뒤 조정할 수 있어요");
      return;
    }
    toast.hide();
    router.push("/outfit-adjust");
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
    // 추천 결과는 옷 고르기 상태부터 보인다.
    if (snap === "peek") setSnap("half");
    // 옷 목록을 내린 채 열어도 칸이 화면 안에서 열리게 맨 위로 올린다.
    listRef.current?.scrollTo({ y: 0, animated: false });
  };
  // 고정한 추천 목록에서 그사이 지운 옷은 빼고 그린다. 모두 지워졌으면 칸을 닫는다.
  const livePicks = (suggest?.picks ?? [])
    .map((item) => catalogMap.get(item.key))
    .filter((item): item is CatalogItem => Boolean(item));
  const suggestOpen = suggest !== null && livePicks.length > 0;
  // 추천 칸이 열린 옷 고르기 시트는 추천 칸이 다 보이는 높이까지는 올라온다.
  const stageH = stageHeightOf(
    snap,
    body,
    suggestOpen && suggestHeight > 0 ? HALF_HEAD + suggestHeight + HALF_FOOT : 0,
  );
  const figureH = Math.max(0, stageH - TOOLS.height - TOOLS.bottom);
  figureSize.current = { width: stageWidth, height: figureH, person: personBox };
  // 추천 칸이 열려 무대가 낮아지면 범위도 줄어든다. 그릴 때도 지금 범위로 묶는다.
  const shownPan = clampPan(pan, zoom, figureSize.current);
  const look = todayLookOf(twinKey);
  const today = look
    ? {
        outfit: look.items.map(samplePiece),
        title: outfitTitle(look.items.map(samplePiece), shortOf),
      }
    : null;

  const twinName = presetTwin(twinKey).name;
  const faceButton = (
    <Pressable
      role="button"
      aria-label={`${twinName}, 트윈 메뉴 열기`}
      onPress={() => setSheet("twin")}
      style={styles.face}
    >
      <View style={styles.faceClip}>
        <TwinFace twinKey={twinKey} hair={state.twinParams.hair} size={44} />
      </View>
      <View style={styles.faceBadge}>
        <Text style={styles.faceBadgeLabel}>⇄</Text>
      </View>
    </Pressable>
  );

  return (
    <View style={styles.screen} onLayout={onScreenLayout}>
      {/* 화면 읽기 프로그램용 칸 제목. 피팅룸 칸마다 본문 첫 제목이 칸 이름이다. */}
      <Text role="heading" aria-level={2} style={styles.hiddenHeading}>
        코디
      </Text>
      <View
        ref={stageRef}
        testID="coordi-stage"
        onLayout={measureStage}
        style={[styles.stageWrap, { height: stageH }]}
      >
        {snap === "full" ? (
          // 목록 전체: 무대는 72 띠다. 띠 빈 자리를 눌러도 기본으로 돌아간다.
          <View style={styles.band}>
            <Pressable
              aria-hidden
              tabIndex={-1}
              onPress={() => setSnap("peek")}
              style={StyleSheet.absoluteFill}
            />
            {faceButton}
            <Text style={styles.bandName}>{twinName}</Text>
            <View style={styles.flex} />
            <Pressable
              role="button"
              onPress={() => setSnap("peek")}
              hitSlop={{ top: 4, bottom: 4 }}
              style={styles.bandButton}
            >
              <ExpandIcon />
              <Text style={styles.bandButtonLabel}>무대 크게 보기</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* 확대와 옮김은 그림 층만 받는다. 무대 단추는 이 층 밖 형제라, 확대한 뒤 단추를 누르다 손가락이 조금 밀려도 무대가 누름을 가져가지 않는다. */}
            <View
              style={StyleSheet.absoluteFill}
              onLayout={(event) => setStageWidth(event.nativeEvent.layout.width)}
              {...stageTouchStart}
              {...stagePan.panHandlers}
            >
              {/* 트윈 그림은 도구 줄 위 영역에 맞춰 전신이 다 보이게 그린다. 옷 고르기 상태에서 무대를 누르면 기본으로 돌아간다. */}
              <View
                style={[
                  styles.stageInner,
                  {
                    height: figureH,
                    transform: [
                      { translateX: shownPan.x },
                      { translateY: shownPan.y },
                      { scale: zoom },
                    ],
                  },
                ]}
                {...(snap === "half" ? stageTap : {})}
              >
                <CoordiStage
                  twinKey={twinKey}
                  outfit={outfit}
                  layeredOnly
                  catalog={catalogMap}
                  twinParams={state.twinParams}
                  onPersonBox={setPersonBox}
                  onTapPiece={(piece) => {
                    if (!stageDragged.current) takeOff(piece);
                  }}
                />
              </View>
            </View>

            <View pointerEvents="box-none" style={styles.leftTop}>
              {faceButton}
              <Pressable
                role="button"
                aria-label={outfit.length > 0 ? "옷 비우기" : "입은 옷이 없어요"}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={clear}
                style={[styles.pill, outfit.length === 0 && styles.dim]}
              >
                <HangerIcon />
                <Text style={styles.pillLabel}>옷 비우기</Text>
              </Pressable>
              {challenge ? <ChallengeChip title={challenge.title} /> : null}
            </View>
            <View pointerEvents="box-none" style={styles.rightTop}>
              <Pressable role="button" onPress={() => setSheet("my")} style={styles.roundButton}>
                <View style={styles.round}>
                  <View aria-hidden style={styles.bookmark}>
                    <View style={styles.bookmarkNotch} />
                  </View>
                </View>
                <Text style={styles.roundLabel}>내 코디</Text>
              </Pressable>
              <Pressable role="button" onPress={adjust} style={styles.roundButton}>
                <View style={styles.round}>
                  <SlidersIcon />
                </View>
                <Text style={styles.roundLabel}>조정하기</Text>
              </Pressable>
            </View>
            <View pointerEvents="box-none" style={styles.tools}>
              <Pressable
                role="button"
                onPress={() => setSheet("suggest")}
                style={[styles.pill, styles.pillTall]}
              >
                <View aria-hidden style={styles.bulb}>
                  <View style={styles.bulbGlass} />
                  <View style={styles.bulbBase} />
                </View>
                <Text maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE} style={styles.pillTallLabel}>
                  코디 추천
                </Text>
              </Pressable>
              {generate.button}
            </View>
          </>
        )}
      </View>

      <View
        style={[
          styles.sheet,
          { marginTop: -(snap === "full" ? SHEET_OVERLAP.band : SHEET_OVERLAP.stage) },
        ]}
      >
        <View
          role="button"
          aria-label={snap === "full" ? "옷 목록 내리기" : "옷 목록 크게 올리기"}
          style={styles.handleArea}
          {...gripProps}
        >
          <View style={styles.handle} />
        </View>
        <CoordiGarmentSheet
          snap={snap}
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
          showStrip={snap === "half" && !suggestOpen}
          tab={tab}
          onTab={setTab}
          onWear={wear}
          onDetail={(item) => item.ref.kind === "garment" && router.push(`/garment/${item.ref.id}`)}
          onAdd={() => setSheet("add")}
          onPickOutfit={pickOutfit}
          listRef={listRef}
          onSuggestionHeight={setSuggestHeight}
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

/** 「조정하기」 의 가로 막대 두 줄과 손잡이 원 */
function SlidersIcon() {
  return (
    <View aria-hidden style={styles.icon22}>
      <View style={[styles.sliderLine, { top: 6 }]} />
      <View style={[styles.sliderKnob, { top: 3, left: 11 }]} />
      <View style={[styles.sliderLine, { top: 15 }]} />
      <View style={[styles.sliderKnob, { top: 12, left: 4 }]} />
    </View>
  );
}

/** 「옷 비우기」 의 옷걸이: 위 갈고리, 양쪽 어깨선, 아래 가로선 */
function HangerIcon() {
  return (
    <View aria-hidden style={styles.icon18}>
      <View style={styles.hangerHook} />
      <View style={[styles.hangerArm, styles.hangerArmLeft]} />
      <View style={[styles.hangerArm, styles.hangerArmRight]} />
      <View style={styles.hangerBar} />
    </View>
  );
}

/** 「무대 크게 보기」 의 대각선 양쪽 화살표 */
function ExpandIcon() {
  return (
    <View aria-hidden style={styles.icon22}>
      <View style={styles.expandLine} />
      <View style={[styles.expandHead, styles.expandHeadTop]} />
      <View style={[styles.expandHead, styles.expandHeadBottom]} />
    </View>
  );
}

// 자리와 크기는 개선 시안 v3 코디 무대(01_coordi, 402x874 기준)를 따른다.
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  flex: { flex: 1 },
  hiddenHeading: { position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" },
  stageWrap: { overflow: "hidden", backgroundColor: STAGE_PINK },
  stageInner: { position: "absolute", top: 0, left: 0, right: 0 },
  leftTop: { position: "absolute", top: 12, left: 16, gap: 10, alignItems: "flex-start" },
  face: { width: 48, height: 48 },
  faceClip: {
    flex: 1,
    overflow: "hidden",
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "#F1EFED",
  },
  faceBadge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: INK,
  },
  faceBadgeLabel: { color: "#fff", fontSize: 10, lineHeight: 12 },
  pill: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 18,
    backgroundColor: "#fff",
  },
  pillLabel: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: INK },
  pillTall: { height: 44, borderRadius: 22, paddingLeft: 14, paddingRight: 18 },
  pillTallLabel: { fontSize: 15, lineHeight: 20, fontWeight: "600", color: INK },
  dim: { opacity: 0.38 },
  icon18: { width: 18, height: 18 },
  hangerHook: {
    position: "absolute",
    left: 6.5,
    top: 1,
    width: 5,
    height: 5,
    borderTopWidth: 1.75,
    borderRightWidth: 1.75,
    borderTopRightRadius: 3,
    borderColor: INK,
  },
  // 어깨선은 갈고리 아래(가운데 9, 6)에서 양 끝 아래(1.5, 14)와 (16.5, 14)로 내려온다.
  hangerArm: {
    position: "absolute",
    top: 9.5,
    width: 10.4,
    height: 1.75,
    borderRadius: 1,
    backgroundColor: INK,
  },
  hangerArmLeft: { left: 0.8, transform: [{ rotate: "-46deg" }] },
  hangerArmRight: { right: 0.8, transform: [{ rotate: "46deg" }] },
  hangerBar: {
    position: "absolute",
    left: 1.5,
    right: 1.5,
    top: 13.2,
    height: 1.75,
    borderRadius: 1,
    backgroundColor: INK,
  },
  rightTop: { position: "absolute", top: 12, right: 12, width: 56, gap: 12, alignItems: "center" },
  roundButton: { width: 56, alignItems: "center", gap: 4 },
  round: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: "#fff",
  },
  roundLabel: {
    width: 72,
    textAlign: "center",
    fontSize: 12,
    lineHeight: 16,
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
    backgroundColor: "#fff",
    transform: [{ rotate: "45deg" }],
  },
  icon22: { width: 22, height: 22 },
  sliderLine: {
    position: "absolute",
    left: 2,
    right: 2,
    height: 1.75,
    borderRadius: 1,
    backgroundColor: INK,
  },
  sliderKnob: {
    position: "absolute",
    width: 7,
    height: 7,
    borderRadius: 3.5,
    borderWidth: 1.75,
    borderColor: INK,
    backgroundColor: "#fff",
  },
  expandLine: {
    position: "absolute",
    left: 10.1,
    top: 2,
    width: 1.75,
    height: 18,
    borderRadius: 1,
    backgroundColor: INK,
    transform: [{ rotate: "45deg" }],
  },
  expandHead: {
    position: "absolute",
    width: 7,
    height: 7,
    borderColor: INK,
  },
  expandHeadTop: { right: 3, top: 3, borderTopWidth: 1.75, borderRightWidth: 1.75 },
  expandHeadBottom: { left: 3, bottom: 3, borderBottomWidth: 1.75, borderLeftWidth: 1.75 },
  // 전구 16: 동그란 유리와 아래 받침
  bulb: { width: 16, height: 16, alignItems: "center" },
  bulbGlass: { width: 11, height: 11, borderRadius: 5.5, borderWidth: 1.75, borderColor: INK },
  bulbBase: { width: 6, height: 3, marginTop: 1, borderRadius: 1, backgroundColor: INK },
  // 무대 바닥 도구 줄 48: 시트가 무대 아래 20 을 덮으므로 아랫변을 무대 끝에서 28 위에 둔다.
  tools: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: TOOLS.bottom,
    height: TOOLS.height,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  band: {
    height: BAND,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 16,
    paddingRight: 8,
  },
  bandName: { fontSize: 15, lineHeight: 20, fontWeight: "600", color: INK, pointerEvents: "none" },
  bandButton: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 8,
  },
  bandButtonLabel: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: INK },
  sheet: {
    flex: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: "#fff",
    boxShadow: "0px -4px 20px rgba(23,21,23,0.08)",
  },
  // 손잡이 칸 23 은 시안의 손잡이 위 8, 손잡이 5, 칩 위 10 을 합친 높이다.
  handleArea: { height: 23, alignItems: "center", paddingTop: 8 },
  handle: { width: 36, height: 5, borderRadius: 3, backgroundColor: "#D3D0CC" },
});
