import {
  outfitTitle,
  RECOMMENDED_LOOKS,
  refKey,
  samplePiece,
  type OutfitPiece,
  type RecommendedLook,
} from "@nuno/outfit";
import {
  HOME_LOOK_LABEL,
  LOOKBOOK_LOAD_FAILED,
  SOME_LOOKS_LOAD_FAILED,
} from "@nuno/lookbook";
import {
  DEFAULT_PRESET_TWIN,
  PRESET_TWINS,
  presetTwin,
  type PresetTwinKey,
  type TwinParams,
} from "@nuno/twin";
import { categoryLabel, type GarmentMethod } from "@nuno/wardrobe";
import {
  CHALLENGE_CLOSED,
  CHALLENGE_LOAD_FAILED,
  FEED_TABS,
  HOME_SEARCH_PLACEHOLDER,
  type FeedTab,
} from "@nuno/feed";
import {
  Tabs,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
  useScrollToTop,
} from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageSourcePropType,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import {
  changeOutfit,
  leaveOutfitNotice,
  loadCoordi,
  onCoordiChange,
  wearTodayLook,
} from "../../src/composition/outfit";
import { onAccountChange } from "../../src/composition/account";
import {
  joinChallenge,
  lastReadChallengeOn,
  loadCurrentChallenge,
  type WeeklyChallenge,
} from "../../src/composition/challenge";
import {
  loadHomeView,
  onHomeLookChange,
  type BookLook,
  type HomeLookView,
} from "../../src/composition/lookbook";
import { canOpenTwinMarket } from "../../src/composition/market";
import { hasUnreadNotifications } from "../../src/composition/notifications";
import { completeTour } from "../../src/composition/profile";
import {
  loadCurrentTwin,
  loadTwinParams,
  onTwinChange,
  onTwinLookChange,
  switchTwin,
} from "../../src/composition/twin";
import {
  loadClosetImages,
  loadRecentGarments,
  onClosetChange,
  type ClosetView,
} from "../../src/composition/wardrobe";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AddGarmentSheet } from "../../src/ui/add-garment-sheet";
import { buildCatalog } from "../../src/ui/coordi-catalog";
import { FirstTour } from "../../src/ui/first-tour";
import { FeedMineMenu, HomeFeedSheet } from "../../src/ui/home-feed-sheet";
import { HomeRecoStrip } from "../../src/ui/home-reco-strip";
import { FlagIcon } from "../../src/ui/challenge-card";
import { CartButton } from "../../src/ui/cart-button";
import { BagIcon, BellIcon, SearchIcon } from "../../src/ui/line-icon";
import {
  LIST_LOADING,
  LoadFailed,
  LoadingMark,
  PartialLoadFailed,
} from "../../src/ui/load-failed";
import { LookCard } from "../../src/ui/look-card";
import { pressedState } from "../../src/ui/pressed-state";
import { LOOK_PHOTOS } from "../../src/ui/sample-assets";
import { GarmentCard } from "../../src/ui/garment-card";
import { homeLookTitle } from "../../src/ui/home-look-card";
import { HomeLookPicture } from "../../src/ui/home-look-picture";
import { useProfile } from "../../src/ui/profile-gate";
import { useAppToast } from "../../src/ui/app-toast";
import { TwinOutfitPhoto } from "../../src/ui/twin-outfit-photo";
import { TwinSwitchSheet } from "../../src/ui/twin-switch-sheet";
import { useFeedOn } from "../../src/ui/use-feed-on";
import { useStartGarment } from "../../src/ui/use-start-garment";
import { TwinFace } from "../../src/ui/twin-face";
import { FIXED_BOX_FONT_SCALE } from "../../src/ui/font-scale";
import { Text } from "../../src/ui/text";
import { useShownEffect } from "../../src/ui/use-shown-effect";

const INK = "#151314";
const ACCENT = "#B8233F";
const SUB = "#5F5C56";
/** 홈 머리 줄 높이(상태 표시줄 아래). 피팅룸 머리 줄과 같다 */
const HEADER_HEIGHT = 52;
const LINE = "#E7E6E3";
const SURFACE = "#F6F5F3";

// 홈 시트 두 칸. 「최근 추가한 옷」 은 옷장 두 칸을 합쳐 마지막에 추가한 옷부터 12벌을 3열로 보인다.
// 「최근 저장한 룩」 은 기기 견본 룩과 서버 완성 룩을 최근 저장 순으로 보인다. 완성 룩은 「모든 룩」 크게 보기로 연다.
// 칸이 비면 빈 안내 대신 추천 코디 줄을 보인다.
// 칸은 role tab 이 아니라 단추다. 하단 탭 셋만 tab 으로 센다.
// 2차 출시 범위에서 로그인했고 피드 스위치가 켜졌으면 두 칸 대신 「추천」, 「팔로잉」 피드다(HomeFeedSheet).
const CELLS = [
  { key: "recentLooks", label: "최근 저장한 룩" },
  { key: "recentGarments", label: "최근 추가한 옷" },
] as const;

type CellKey = (typeof CELLS)[number]["key"];

/** 홈 「최근 저장한 룩」 카드 수(와이어프레임 8장) */
const RECENT_LOOK_LIMIT = 8;

/** 시트 좌우 여백과 카드 사이(룩 두 열 16, 옷 세 열 8) */
const SIDE = 16;
const LOOK_GAP = 16;
const GARMENT_GAP = 8;

// 홈 무대: 홈 화면 룩을 골랐으면 그 룩이, 아니면 대표 트윈의 기본 코디 완성 사진이 흰 바탕 위에 선다.
// 기본 코디는 꾸민 헤어와 메이크업을 반영하고 입힌 옷은 반영하지 않는다.
export default function HomeScreen() {
  const { profile, refresh } = useProfile();
  // 설정 「사용법 다시 보기」 로 왔으면 「첫 코디를 룩북에 저장했어요」 장 없이 안내 첫 장부터 연다.
  const { tour, feedTop } = useLocalSearchParams<{ tour?: string; feedTop?: string }>();
  // 처음 둘러보기는 홈이 보일 때만 띄운다. 다른 탭으로 가면 그 탭 위에 남지 않는다.
  const focused = useIsFocused();
  const toast = useAppToast();
  const { show } = toast;
  const [twin, setTwin] = useState<PresetTwinKey | null>(null);
  // 무대 트윈의 저장한 헤어와 메이크업. 홈 무대 코디 사진과 얼굴 원이 그 모습으로 보인다.
  const [savedLook, setSavedLook] = useState<
    (Pick<TwinParams, "hair" | "makeup"> & { twin: PresetTwinKey }) | null
  >(null);
  const look: Pick<TwinParams, "hair" | "makeup"> = savedLook?.twin === twin ? savedLook : {};
  const [switching, setSwitching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [cell, setCell] = useState<CellKey>("recentLooks");
  // 홈 피드를 보일지. 이 앱 실행에서 아직 판정하지 않았으면 null 이고, 그동안 시트 탭을 그리지 않는다.
  // 탭 막대와 같은 훅으로 판정해, 스위치 첫 읽기가 끊겨도 다시 읽어 하단 「탐색」 탭과 같은 출시 판으로 맞춘다.
  const feedOn = useFeedOn();
  const [feedTab, setFeedTab] = useState<FeedTab>("recommended");
  const [feedEnd, setFeedEnd] = useState(0);
  const [feedReload, setFeedReload] = useState(0);
  const [mineMenu, setMineMenu] = useState(false);
  // 이번 주 챌린지. 피드가 닫혔거나 그 주 챌린지가 없으면 null 이고 무대 「챌린지」 와 카드를 그리지 않는다.
  // undefined 는 아직 읽지 못한 것이고 null 은 이번 주 챌린지가 없는 것이다.
  const [challenge, setChallenge] = useState<WeeklyChallenge | null | undefined>(undefined);
  // 읽기 전에는 지난번에 있었는지로 버튼 자리를 정한다. 늦게 끼어들면 아래 「룩북」 버튼이 밀린다.
  const challengeOn = challenge === undefined ? lastReadChallengeOn() : challenge !== null;
  // 트윈 마켓 스위치. 2차 출시 홈(feedOn)에서만 머리글 장바구니, 무대 「마켓」, 「트윈 마켓 새 상품」 줄을 연다.
  const [marketSwitch, setMarketSwitch] = useState(false);
  const marketOn = feedOn === true && marketSwitch;
  // 2차 출시 홈 「트윈 바꾸기」 시트의 트윈별 키. 시트를 열 때 읽는다.
  const [heights, setHeights] = useState<Partial<Record<PresetTwinKey, number>> | undefined>(undefined);
  const contentHeight = useRef(0);
  const nearEnd = useRef(false);
  // 두 칸 목록은 읽기 전 null 이다. 다 읽고 0건일 때만 추천 코디 줄을 보인다.
  const [recent, setRecent] = useState<ClosetView | null>(null);
  /** 「최근 저장한 룩」. serverRead 가 거짓이면 서버 룩이 빠져 있다 */
  const [recentLooks, setRecentLooks] = useState<{ looks: BookLook[]; serverRead: boolean } | null>(
    null,
  );
  const looks = recentLooks?.looks ?? null;
  // 홈 화면 룩. 「최근 저장한 룩」 과 같은 책장 읽기에서 함께 받는다
  const [home, setHome] = useState<HomeLookView | null>(null);
  const homeRefetched = useRef(false);
  const [failed, setFailed] = useState<Record<CellKey, boolean>>({
    recentLooks: false,
    recentGarments: false,
  });
  const [outfitName, setOutfitName] = useState("");
  // 읽지 않은 알림이 있으면 종 버튼에 점을 단다. 가입 전에는 서버를 부르지 않아 점이 없다.
  // 이 화면에서 아직 판정하지 않았으면 null 이다.
  const [unread, setUnread] = useState<boolean | null>(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  // 머리 줄 코디 이름 폭. 왼쪽 얼굴(여백 16, 원 36, 간격 10)과 오른쪽 아이콘(각 44, 여백 6) 사이에서 8 을 띄운다.
  const headOutfitWidth = Math.min(240, windowWidth - 62 - (marketOn ? 94 : 50) - 8);
  const [sheetWidth, setSheetWidth] = useState(0);
  const { start } = useStartGarment("mine");
  // 처음 둘러보기 1 / 2 가 밝히는 무대 「코디」 단추
  const coordiButton = useRef<ViewInstance>(null);

  // 시트 탭을 누르면 시트 윗변까지 올린다. 시트가 화면 위에 닿으면 머리글이 트윈 얼굴, 이름, 코디 이름으로 바뀐다.
  const scroll = useRef<ScrollViewInstance>(null);
  // 홈을 보는 중에 하단 「홈」 을 다시 누르면 맨 위로 간다.
  useScrollToTop(scroll);
  const [sheetY, setSheetY] = useState<number | null>(null);
  const [viewHeight, setViewHeight] = useState(0);
  const [raised, setRaised] = useState(false);

  const loadOutfitName = useCallback(() => {
    void Promise.all([loadCoordi(), loadClosetImages("mine")]).then(([state, garments]) => {
      const names = new Map(buildCatalog(garments).map((item) => [item.key, item.name]));
      const nameOf = (piece: OutfitPiece) => names.get(refKey(piece.ref)) ?? "";
      setOutfitName(outfitTitle(state.outfit, nameOf));
    });
  }, []);

  // 서버 룩을 보던 중이면 다시 읽지 못해도 그대로 둔다
  const showLooks = useCallback(
    ({ recent: looks, serverRead }: Awaited<ReturnType<typeof loadHomeView>>) =>
      setRecentLooks((now) => (now?.serverRead && !serverRead ? now : { looks, serverRead })),
    [],
  );
  const retryLooks = () => {
    setRecentLooks(null);
    loadHomeView().then(
      (next) => {
        showLooks(next);
        setHome(next.home);
      },
      () => setFailed((current) => ({ ...current, recentLooks: true })),
    );
  };

  useShownEffect(
    useCallback(() => {
      const load = () => {
        const fail = (key: CellKey) => setFailed((current) => ({ ...current, [key]: true }));
        const ok = (key: CellKey) => setFailed((current) => ({ ...current, [key]: false }));
        loadRecentGarments().then(
          (next) => (setRecent(next), ok("recentGarments")),
          () => fail("recentGarments"),
        );
        loadHomeView().then(
          (next) => {
            showLooks(next);
            setHome(next.home);
            // 다른 화면(「트윈」 칸 「대표로 설정」, 코디 「내 트윈」)에서 바꾼 대표 트윈도 받는다
            setTwin(next.home.rep);
            ok("recentLooks");
          },
          () => fail("recentLooks"),
        );
        loadOutfitName();
      };
      load();
      const offCloset = onClosetChange(load);
      const offCoordi = onCoordiChange(loadOutfitName);
      const offTwin = onTwinChange(load);
      const offHome = onHomeLookChange(load);
      const offAccount = onAccountChange(load);
      return () => {
        offCloset();
        offCoordi();
        offTwin();
        offHome();
        offAccount();
      };
    }, [loadOutfitName, showLooks]),
  );

  // 챌린지를 읽지 못하면 보이던 것을 그대로 둔다. 무대 버튼이 사라져 아래 버튼이 옮겨 가지 않게 한다.
  const loadChallenge = useCallback(() => {
    loadCurrentChallenge().then(
      (next) => {
        if (next !== undefined) setChallenge(next);
      },
      () => undefined,
    );
  }, []);
  const loadFeedExtras = useCallback(() => {
    loadChallenge();
    canOpenTwinMarket().then(setMarketSwitch, () => setMarketSwitch(false));
  }, [loadChallenge]);
  useShownEffect(loadFeedExtras);
  useEffect(() => onAccountChange(loadFeedExtras), [loadFeedExtras]);
  // 피드가 늦게 열리면(스위치 다시 읽기) 챌린지와 마켓도 다시 읽는다. 처음부터 열려 있었으면 위에서 이미 읽었다.
  const feedWasOn = useRef(feedOn === true);
  useEffect(() => {
    if (feedOn && !feedWasOn.current) loadFeedExtras();
    feedWasOn.current = feedOn === true;
  }, [feedOn, loadFeedExtras]);

  // 게시물을 올리고 돌아오면 「추천」 을 맨 위부터 다시 읽는다.
  useEffect(() => {
    if (!feedTop) return;
    setFeedTab("recommended");
    setFeedReload((n) => n + 1);
    loadChallenge();
    if (sheetY !== null) scroll.current?.scrollTo({ y: sheetY, animated: false });
    router.setParams({ feedTop: undefined });
    // sheetY 는 이 효과가 처음 돌 때의 값이면 된다.
  }, [feedTop]);

  const loadUnread = useCallback(() => {
    // 읽지 못하면 빨간 점을 보이던 대로 둔다.
    hasUnreadNotifications().then(
      (next) => {
        if (next !== undefined) setUnread(next);
      },
      () => undefined,
    );
  }, []);
  useShownEffect(loadUnread);
  useEffect(() => onAccountChange(loadUnread), [loadUnread]);

  useEffect(() => {
    loadCurrentTwin().then(setTwin, (caught: unknown) => show(String(caught)));
  }, [show]);
  useEffect(
    () =>
      onTwinChange(() => {
        loadCurrentTwin().then(setTwin, () => undefined);
      }),
    [],
  );

  const loadLook = useCallback(() => {
    if (!twin) return;
    loadTwinParams(twin).then(
      ({ hair, makeup }) => setSavedLook({ twin, hair, makeup }),
      () => setSavedLook(null),
    );
  }, [twin]);
  useFocusEffect(loadLook);
  useEffect(() => onTwinChange(loadLook), [loadLook]);
  useEffect(() => onTwinLookChange(loadLook), [loadLook]);

  // 키를 다 읽은 뒤에 시트를 연다. 먼저 열면 지난번 키가 잠깐 보이고, 키 줄이 생기며 시트 높이가 바뀐다.
  const openSwitch = () => {
    if (feedOn !== true) {
      setHeights(undefined);
      setSwitching(true);
      return;
    }
    void Promise.all(
      PRESET_TWINS.map((item) => loadTwinParams(item.key).then((params) => [item.key, params.heightCm] as const)),
    )
      .then(
        (pairs) => setHeights(Object.fromEntries(pairs)),
        () => setHeights(undefined),
      )
      .finally(() => setSwitching(true));
  };

  const pick = async (key: PresetTwinKey) => {
    if (key === twin) {
      setSwitching(false);
      return;
    }
    await switchTwin(key);
    setTwin(key);
    setSwitching(false);
    show(`${presetTwin(key).name} 트윈으로 바꿨어요`);
  };

  const finishTour = async () => {
    await completeTour();
    await refresh();
  };

  const openCell = (key: CellKey) => {
    setCell(key);
    if (sheetY !== null) scroll.current?.scrollTo({ y: sheetY, animated: true });
  };

  const openFeedTab = (key: FeedTab) => {
    setFeedTab(key);
    if (sheetY !== null) scroll.current?.scrollTo({ y: sheetY, animated: true });
  };

  const openCoordi = () => router.navigate("/fitting/coordi");
  // 「참여하기」 와 무대 「챌린지」: 참여한 상태로 피팅룸 「코디」 로 간다.
  const joinWeeklyChallenge = () => {
    void (async () => {
      const live = challenge ?? (await loadCurrentChallenge());
      if (live !== undefined) setChallenge(live);
      if (!live) {
        toast.show(live === null ? CHALLENGE_CLOSED : CHALLENGE_LOAD_FAILED);
        return;
      }
      await joinChallenge(live);
      openCoordi();
    })();
  };

  // 추천 코디 카드는 코디 탭 「추천 코디」 카드와 같이 그 코디를 입힌다.
  // 알림과 「되돌리기」 는 코디 무대에 넘겨, 코디 탭 카드를 누를 때와 같은 무대 아래 자리에 뜨게 한다.
  const wearReco = (look: RecommendedLook) => {
    const twinKey = twin;
    void changeOutfit(look.items.map(samplePiece)).then((before) => {
      if (before && twinKey)
        leaveOutfitNotice({ message: `${look.name} 코디로 바꿨어요`, before, twinKey });
      openCoordi();
    });
  };

  const onPickMethod = (method: GarmentMethod) => {
    setAdding(false);
    if (method === "camera")
      router.push({ pathname: "/garment/new/shoot", params: { from: "mine" } });
    else void start("album");
  };

  const inner = Math.max(0, sheetWidth - SIDE * 2);
  const lookWidth = (inner - LOOK_GAP) / 2;
  const garmentWidth = (inner - GARMENT_GAP * 2) / 3;

  // 대표 트윈을 막 바꿔 아직 다시 읽기 전이면 앞 트윈의 홈 화면 룩을 그리지 않는다
  const chosen = home && home.rep === twin ? home.chosen : null;
  const looksEmpty = looks !== null && looks.length === 0;
  const garmentsEmpty = recent !== null && recent.garments.length === 0;
  const cellEmpty = cell === "recentLooks" ? looksEmpty : garmentsEmpty;
  const cellLoaded = cell === "recentLooks" ? looks !== null : recent !== null;

  const textButton = (label: string, onPress: () => void, ariaLabel?: string): ReactNode => (
    <Pressable role="button" aria-label={ariaLabel} onPress={onPress} style={styles.textButton}>
      <Text style={styles.textButtonLabel}>{label}</Text>
    </Pressable>
  );

  let content: ReactNode;
  if (feedOn === null) {
    content = <LoadingMark label={LIST_LOADING} />;
  } else if (feedOn) {
    content = (
      <HomeFeedSheet
        tab={feedTab}
        width={sheetWidth}
        twinKey={twin}
        hair={look.hair}
        endSignal={feedEnd}
        reloadSignal={feedReload}
        onMine={() => setMineMenu(true)}
        challenge={challenge ?? null}
        onJoinChallenge={joinWeeklyChallenge}
        marketOn={marketOn}
      />
    );
  } else if (!cellLoaded) {
    content = failed[cell] ? (
      <Text style={styles.loadFailed}>목록을 불러오지 못했어요</Text>
    ) : (
      <LoadingMark key={cell} label={LIST_LOADING} />
    );
  } else if (cell === "recentLooks" && looksEmpty && !recentLooks?.serverRead) {
    content = <LoadFailed message={LOOKBOOK_LOAD_FAILED} onRetry={retryLooks} />;
  } else if (cellEmpty) {
    content = twin ? (
      <HomeRecoStrip
        twinKey={twin}
        action={
          cell === "recentLooks"
            ? textButton("코디하러 가기 ›", openCoordi, "코디하러 가기")
            : textButton("+ 옷 추가", () => setAdding(true), "옷 추가")
        }
        onPick={wearReco}
      />
    ) : null;
  } else if (cell === "recentLooks" && looks) {
    content = (
      <View>
        {recentLooks?.serverRead ? null : (
          <PartialLoadFailed message={SOME_LOOKS_LOAD_FAILED} onRetry={retryLooks} />
        )}
        <View style={styles.countRow}>
          <Text style={styles.count}>저장한 룩 {looks.length}개</Text>
          {textButton("내 룩북 전체 보기 ›", () => router.navigate("/fitting/lookbook"))}
        </View>
        <View style={[styles.grid, styles.lookGrid]}>
          {looks.slice(0, RECENT_LOOK_LIMIT).map((look) => (
            <View key={look.key} style={{ width: lookWidth }}>
              <LookCard
                look={look}
                onPress={() =>
                  look.kind === "device"
                    ? router.push(`/look/${look.look.id}`)
                    : router.push({
                        pathname: "/lookbook/[id]",
                        params: { id: "all", look: look.key },
                      })
                }
              />
            </View>
          ))}
        </View>
      </View>
    );
  } else if (recent) {
    content = (
      <View>
        <View style={styles.countRow}>
          <Text style={styles.count}>
            내 옷 {recent.counts.mine}벌, 담은 옷 {recent.counts.wanted}벌
          </Text>
          {textButton("옷장 보기 ›", () => router.navigate("/fitting/closet"))}
        </View>
        <View style={[styles.grid, styles.garmentGrid]}>
          {recent.garments.map((garment) => (
            <View key={garment.id} style={{ width: garmentWidth }}>
              <GarmentCard
                name={garment.name}
                thumbUri={garment.thumbUri}
                subline={categoryLabel(garment.category)}
                wanted={garment.closet === "wanted"}
                onPress={() => router.push(`/garment/${garment.id}`)}
              />
            </View>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Tabs.Screen
        options={{
          headerTitle:
            raised && twin
              ? () => (
                  <View style={styles.headTwin}>
                    <View style={styles.headFace}>
                      <TwinFace twinKey={twin} hair={look.hair} size={36} />
                    </View>
                    <View>
                      <Text role="heading" aria-level={1} style={styles.headName}>
                        {presetTwin(twin).name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.headOutfit, { maxWidth: headOutfitWidth }]}>
                        {chosen && home ? homeLookTitle(home) : outfitName}
                      </Text>
                    </View>
                  </View>
                )
              : () => (
                  <View style={styles.wordmarkRow}>
                    <Text role="heading" aria-level={1} style={styles.wordmark}>
                      NUNO
                    </Text>
                    <View style={styles.wordmarkDot} />
                  </View>
                ),
          headerTitleAlign: "left",
          headerTitleContainerStyle: styles.wordmarkBox,
          // 2차 출시 홈은 머리글 아래 검색창이 이어지므로 머리글 밑줄을 뺀다(와이어프레임 「S02 홈」).
          headerStyle: StyleSheet.flatten([
            styles.header,
            feedOn === true && styles.headerFlat,
            { height: HEADER_HEIGHT + insets.top },
          ]),
          headerShadowVisible: false,
          // 2차 출시 홈은 종 왼쪽에 장바구니를 둔다(와이어프레임 「S02 홈」 의 메시지 자리를 종이 맡는다).
          headerRight: () => (
            <View style={styles.headerRight}>
              {marketOn ? <CartButton onPress={() => router.push("/twin-market/cart")} /> : null}
              <Pressable
                role="button"
                aria-label="알림"
                // 판정을 마쳤는지 시험이 기다릴 수 있게 상태를 둔다.
                testID={unread === null ? "bell" : unread ? "bell-has-unread" : "bell-no-unread"}
                onPress={() => router.push("/notifications")}
                style={styles.bell}
              >
                <BellIcon color={INK} />
                {unread ? <View testID="bell-unread" style={styles.bellDot} /> : null}
              </Pressable>
            </View>
          ),
        }}
      />
      {/* 2차 출시 홈(피드가 열림)은 머리글 아래 검색창이 「탐색 검색」 을 연다. 1차 출시 홈에는 없다. */}
      {feedOn === true ? (
        <View style={styles.searchRow}>
          <Pressable
            role="button"
            aria-label="탐색 검색 열기"
            onPress={() => router.push("/explore-search")}
            style={styles.searchBar}
          >
            <SearchIcon color={SUB} />
            <Text style={styles.searchPlaceholder}>{HOME_SEARCH_PLACEHOLDER}</Text>
          </Pressable>
        </View>
      ) : null}
      <ScrollView
        ref={scroll}
        scrollEventThrottle={16}
        onLayout={(event) => {
          // 웹은 다른 화면에 가려진 동안 크기를 0 으로 알린다. 그 값을 쓰면 목록이 짧아져 돌아올 때 보던 자리를 잃는다.
          const { height } = event.nativeEvent.layout;
          if (height > 0) setViewHeight(height);
        }}
        onContentSizeChange={(_, height) => {
          contentHeight.current = height;
        }}
        onScroll={(event) => {
          const y = event.nativeEvent.contentOffset.y;
          setRaised(sheetY !== null && y >= sheetY - 8);
          // 피드는 끝에서 400 안쪽에 닿을 때마다 다음 쪽을 붙인다.
          const atEnd = y + viewHeight >= contentHeight.current - 400;
          if (feedOn && atEnd && !nearEnd.current) setFeedEnd((n) => n + 1);
          nearEnd.current = atEnd;
        }}
      >
        <View testID="home-stage" style={styles.stage}>
          {chosen && home ? (
            <HomeLookPicture
              chosen={chosen}
              label={`${HOME_LOOK_LABEL}, ${homeLookTitle(home)}`}
              fit="contain"
              style={styles.stageImage}
              onError={() => {
                if (homeRefetched.current) return;
                homeRefetched.current = true;
                void loadHomeView().then((next) => setHome(next.home), () => undefined);
              }}
            />
          ) : twin ? (
            <TwinOutfitPhoto
              twinKey={twin}
              look={look}
              label={`${presetTwin(twin).name} 기본 코디`}
              style={styles.stageImage}
            />
          ) : null}
          <View style={[styles.stageColumn, styles.stageLeft]}>
            <StageButton label="트윈 바꾸기" onPress={openSwitch}>
              <View testID="stage-twin-face" style={styles.faceCircle}>
                {twin ? <TwinFace twinKey={twin} hair={look.hair} size={46} /> : null}
              </View>
              <View style={styles.swapBadge}>
                <Text style={styles.swapGlyph}>⇄</Text>
              </View>
            </StageButton>
            <StageButton label="오늘 추천" onPress={() => void wearTodayLook().then(openCoordi)}>
              <View style={styles.circle}>
                <SunIcon color={INK} />
              </View>
            </StageButton>
            {feedOn && challengeOn ? (
              <StageButton label="챌린지" onPress={joinWeeklyChallenge}>
                <View style={styles.circle}>
                  <FlagIcon color={INK} />
                </View>
              </StageButton>
            ) : null}
            <StageButton label="룩북" onPress={() => router.navigate("/fitting/lookbook")}>
              <View style={styles.circle}>
                <BookIcon color={INK} />
              </View>
            </StageButton>
          </View>
          <View style={[styles.stageColumn, styles.stageRight]}>
            <StageButton label="트윈 꾸미기" onPress={() => router.push("/twin/edit")}>
              <View style={styles.circle}>
                <WandIcon color={INK} />
              </View>
            </StageButton>
            <StageButton label="코디" strong buttonRef={coordiButton} onPress={openCoordi}>
              <View testID="stage-coordi-circle" style={[styles.circle, styles.circleInk]}>
                <HangerIcon color="#fff" />
              </View>
            </StageButton>
            {marketOn ? (
              <StageButton label="마켓" onPress={() => router.push("/twin-market")}>
                <View style={styles.circle}>
                  <BagIcon color={INK} />
                </View>
              </StageButton>
            ) : null}
          </View>
        </View>

        <View
          style={[styles.sheet, (feedOn || !cellEmpty) && styles.sheetWithList, { minHeight: viewHeight }]}
          onLayout={(event) => {
            const { y, width } = event.nativeEvent.layout;
            if (width === 0) return;
            setSheetY(y);
            setSheetWidth(width);
          }}
        >
          <View style={styles.grip} />
          {feedOn === true ? (
            <View style={styles.cells}>
              {FEED_TABS.map((item) => (
                <Pressable
                  key={item.key}
                  role="button"
                  {...pressedState(feedTab === item.key)}
                  onPress={() => openFeedTab(item.key)}
                  style={StyleSheet.flatten([styles.cell, feedTab === item.key && styles.cellOn])}
                >
                  <Text style={[styles.cellLabel, feedTab === item.key && styles.cellLabelOn]}>
                    {item.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {feedOn === false ? (
          <View style={styles.cells}>
            {CELLS.map((item) => (
              <Pressable
                key={item.key}
                role="button"
                {...pressedState(cell === item.key)}
                onPress={() => openCell(item.key)}
                style={StyleSheet.flatten([styles.cell, cell === item.key && styles.cellOn])}
              >
                <Text style={[styles.cellLabel, cell === item.key && styles.cellLabelOn]}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
          </View>
          ) : null}
          {content}
        </View>
      </ScrollView>

      {/* 2차 출시 피드에서는 검은 원 「+」 가 게시물 올리기를 연다. */}
      {raised && feedOn === true ? (
        <Pressable
          role="button"
          aria-label="게시물 올리기"
          onPress={() => router.push("/post/new")}
          style={styles.floatingPlus}
        >
          <Text style={styles.floatingPlusGlyph}>+</Text>
        </Pressable>
      ) : null}
      {/* 시트를 올렸을 때만 보인다. 칸이 비면 머리 줄 글자 단추가 같은 일을 하므로 숨긴다. */}
      {raised && feedOn === false && cellLoaded && !cellEmpty ? (
        <Pressable
          role="button"
          onPress={cell === "recentLooks" ? openCoordi : () => setAdding(true)}
          style={styles.floating}
        >
          <Text style={styles.floatingLabel}>
            {cell === "recentLooks" ? "+ 코디하기" : "+ 옷 추가"}
          </Text>
        </Pressable>
      ) : null}

      <FeedMineMenu visible={mineMenu} onClose={() => setMineMenu(false)} />
      <TwinSwitchSheet
        visible={switching}
        current={twin ?? DEFAULT_PRESET_TWIN}
        onPick={(key) => void pick(key)}
        onClose={() => setSwitching(false)}
        heights={feedOn === true ? heights : undefined}
      />
      <AddGarmentSheet
        visible={adding}
        counts={recent ? { mine: recent.counts.mine, wanted: recent.counts.wanted } : null}
        onPick={onPickMethod}
        onClose={() => setAdding(false)}
      />
      {/* 룩 목록을 다 읽은 뒤에 연다. 읽기 전에 열면 「첫 코디를 룩북에 저장했어요」 장이 늦게 끼어들어,
          보고 있던 1 / 2 장이 바뀌고 그 장에서 누른 「건너뛰기」 가 사라진다. */}
      <FirstTour
        visible={focused && !profile.tourSeen && (looks !== null || failed.recentLooks)}
        lead={tour !== "replay" && looks !== null && looks.length > 0}
        anchorRef={coordiButton}
        photo={tourPhoto(twin)}
        onAddGarment={() => void finishTour().then(() => setAdding(true))}
        onDone={() => void finishTour()}
      />
    </View>
  );
}

/** 처음 둘러보기 2 / 3 의 완성 룩 사진. 트윈을 읽기 전이나 사진이 없는 트윈이면 기본 트윈의 사진을 쓴다. */
function tourPhoto(twin: PresetTwinKey | null): ImageSourcePropType | undefined {
  const firstLook = (key: string) => LOOK_PHOTOS[RECOMMENDED_LOOKS[key]?.[0]?.key ?? ""];
  return (twin ? firstLook(twin) : undefined) ?? firstLook(DEFAULT_PRESET_TWIN);
}

interface StageButtonProps {
  label: string;
  /** 잉크색 원 「코디」 는 이름을 600 으로 */
  strong?: boolean;
  buttonRef?: RefObject<ViewInstance | null>;
  onPress: () => void;
  children: ReactNode;
}

/** 무대 원형 단추: 원 48 과 아래 이름 13px. 누르는 영역은 원과 이름을 합친 72×70 이다. */
function StageButton({ label, strong, buttonRef, onPress, children }: StageButtonProps) {
  return (
    <Pressable
      ref={buttonRef}
      role="button"
      aria-label={label}
      onPress={onPress}
      style={styles.stageButton}
    >
      <View style={styles.circleBox}>{children}</View>
      <Text
        maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE}
        style={[styles.stageLabel, strong && styles.stageLabelStrong]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// 무대 단추 아이콘(22 칸, 선 굵기 1.75). 글자 기호 대신 View 로 그린다.
const ICON = 22;
const STROKE = 1.75;
const SUN_RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

function SunIcon({ color }: { color: string }) {
  return (
    <View style={icon.box} aria-hidden>
      <View style={[icon.sunCore, { borderColor: color }]} />
      {SUN_RAYS.map((angle) => (
        <View
          key={angle}
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: `${angle}deg` }] }]}
        >
          <View style={[icon.sunRay, { backgroundColor: color }]} />
        </View>
      ))}
    </View>
  );
}

function BookIcon({ color }: { color: string }) {
  return (
    <View style={icon.box} aria-hidden>
      <View style={[icon.page, icon.pageLeft, { borderColor: color }]} />
      <View style={[icon.page, icon.pageRight, { borderColor: color }]} />
    </View>
  );
}

/** 「트윈 꾸미기」 요술봉: 비스듬한 막대와 끝의 반짝임 네 줄 */
function WandIcon({ color }: { color: string }) {
  return (
    <View style={icon.box} aria-hidden>
      <View style={[icon.bar, icon.wand, { backgroundColor: color }]} />
      <View style={[icon.bar, icon.sparkH, { backgroundColor: color }]} />
      <View style={[icon.bar, icon.sparkV, { backgroundColor: color }]} />
      <View style={[icon.bar, icon.sparkDot, { backgroundColor: color }]} />
    </View>
  );
}

function HangerIcon({ color }: { color: string }) {
  return (
    <View style={icon.box} aria-hidden>
      <View style={[icon.hook, { borderTopColor: color, borderRightColor: color }]} />
      <View style={[icon.bar, icon.armLeft, { backgroundColor: color }]} />
      <View style={[icon.bar, icon.armRight, { backgroundColor: color }]} />
      <View style={[icon.bar, icon.rail, { backgroundColor: color }]} />
    </View>
  );
}

const icon = StyleSheet.create({
  box: { width: ICON, height: ICON },
  sunCore: {
    position: "absolute",
    left: 6.5,
    top: 6.5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: STROKE,
  },
  sunRay: {
    position: "absolute",
    left: (ICON - STROKE) / 2,
    top: 0.5,
    width: STROKE,
    height: 3.5,
    borderRadius: STROKE / 2,
  },
  page: { position: "absolute", top: 4, width: 9.875, height: 14, borderWidth: STROKE },
  pageLeft: { left: 2, borderTopLeftRadius: 2, borderBottomLeftRadius: 2 },
  pageRight: { left: 10.125, borderTopRightRadius: 2, borderBottomRightRadius: 2 },
  hook: {
    position: "absolute",
    left: 8.5,
    top: 2,
    width: 5,
    height: 6,
    borderTopWidth: STROKE,
    borderRightWidth: STROKE,
    borderTopRightRadius: 3,
  },
  bar: { position: "absolute", height: STROKE, borderRadius: STROKE / 2 },
  armLeft: { left: 0.5, top: 11.5, width: 12, transform: [{ rotate: "-41deg" }] },
  armRight: { left: 9.5, top: 11.5, width: 12, transform: [{ rotate: "41deg" }] },
  rail: { left: 2, top: 15.5, width: 18 },
  wand: { left: 0.5, top: 13, width: 17, transform: [{ rotate: "-45deg" }] },
  sparkH: { left: 13.5, top: 4.5, width: 7 },
  sparkV: { left: 13.5, top: 4.5, width: 7, transform: [{ rotate: "90deg" }] },
  sparkDot: { left: 18.5, top: 11, width: STROKE },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: { backgroundColor: "#fff", borderBottomWidth: 1, borderBottomColor: LINE },
  headerFlat: { borderBottomWidth: 0 },
  searchRow: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8, backgroundColor: "#fff" },
  searchBar: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#F2F1EF",
  },
  searchPlaceholder: { fontSize: 14, color: "#8A8682" },
  // 시트를 내린 머리 줄 왼쪽 「NUNO」 20px 800. 시트를 올리면 트윈 얼굴과 이름으로 바뀐다.
  // 로고 「NUNO.」: 검정 글자 뒤 주색 점. 점은 글자가 아니라서 머리글 이름은 「NUNO」 그대로다.
  wordmarkRow: { flexDirection: "row", alignItems: "flex-end" },
  wordmark: { fontSize: 20, lineHeight: 26, fontWeight: "800", letterSpacing: 0.5, color: INK },
  wordmarkDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 2,
    marginBottom: 6,
    backgroundColor: ACCENT,
  },
  wordmarkBox: { marginLeft: 16 },
  // 종 24 아이콘, 누르는 영역 44. 오른쪽 끝을 화면 안쪽 16 에 맞춘다.
  headerRight: { flexDirection: "row", alignItems: "center" },
  bell: { width: 44, height: 44, marginRight: 6, alignItems: "center", justifyContent: "center" },
  // 종 오른쪽 위 읽지 않은 알림 점
  bellDot: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E5484D",
    borderWidth: 1.5,
    borderColor: "#fff",
  },
  headTwin: { flexDirection: "row", alignItems: "center", gap: 10 },
  headFace: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#F2F1EF",
  },
  headName: { fontSize: 16, fontWeight: "700", color: INK },
  headOutfit: { fontSize: 13, color: SUB },
  // 무대 448, 사진 높이 420 을 위 12 띄워 가운데에 세운다. 시트가 무대 아래 12 를 덮는다.
  stage: { width: "100%", height: 448, backgroundColor: "#fff" },
  stageImage: { position: "absolute", top: 12, left: 0, width: "100%", height: 420 },
  // 단추 열 가운데는 왼쪽 x48, 오른쪽 x342, 위아래 간격 84(단추 70 + 14).
  stageColumn: { position: "absolute", top: 12, gap: 14 },
  stageLeft: { left: 12 },
  // 오른쪽 열은 「트윈 꾸미기」, 「코디」, 2차 출시의 「마켓」 순이다. 「코디」 는 「오늘 추천」, 「마켓」 은 「챌린지」 와 높이가 같다.
  stageRight: { right: 12 },
  stageButton: { width: 72, height: 70, alignItems: "center", gap: 4 },
  circleBox: { width: 48, height: 48 },
  circle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE,
  },
  circleInk: { backgroundColor: INK },
  faceCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: "#F2F1EF",
  },
  swapBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  swapGlyph: { color: "#fff", fontSize: 10, lineHeight: 12, fontWeight: "700" },
  stageLabel: { fontSize: 13, lineHeight: 18, fontWeight: "500", color: INK },
  stageLabelStrong: { fontWeight: "600" },
  sheet: {
    marginTop: -12,
    paddingTop: 8,
    paddingBottom: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: "#fff",
    shadowColor: INK,
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
  },
  // 떠 있는 단추 48 과 위아래 여백 28 만큼 목록 끝을 비운다.
  sheetWithList: { paddingBottom: 76 },
  grip: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: "rgba(21,19,20,0.2)",
  },
  cells: {
    marginTop: 8,
    paddingHorizontal: SIDE,
    flexDirection: "row",
    gap: 24,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  cell: {
    height: 44,
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
    marginBottom: -1,
  },
  cellOn: { borderBottomColor: INK },
  cellLabel: { fontSize: 16, fontWeight: "500", color: SUB },
  cellLabelOn: { color: INK, fontWeight: "700" },
  countRow: {
    height: 40,
    paddingHorizontal: SIDE,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  count: { fontSize: 13, color: SUB },
  loadFailed: { paddingHorizontal: SIDE, paddingVertical: 24, fontSize: 14, color: SUB },
  textButton: { minHeight: 44, justifyContent: "center" },
  textButtonLabel: { fontSize: 14, fontWeight: "600", color: INK },
  grid: { marginTop: 8, paddingHorizontal: SIDE, flexDirection: "row", flexWrap: "wrap" },
  lookGrid: { columnGap: LOOK_GAP, rowGap: 20 },
  garmentGrid: { columnGap: GARMENT_GAP, rowGap: 16 },
  floating: {
    position: "absolute",
    right: 16,
    bottom: 16,
    height: 48,
    paddingHorizontal: 20,
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: INK,
  },
  floatingLabel: { fontSize: 15, fontWeight: "600", color: "#fff" },
  floatingPlus: {
    position: "absolute",
    right: 16,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
    boxShadow: "0px 4px 12px rgba(21,19,20,0.2)",
  },
  floatingPlusGlyph: { fontSize: 28, lineHeight: 30, fontWeight: "400", color: "#fff" },
});
