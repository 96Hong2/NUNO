import type { PresetTwinKey, TwinHair } from "@nuno/twin";
import { Tabs, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  loadCurrentTwin,
  loadTwinParams,
  onTwinChange,
  onTwinLookChange,
} from "../../src/composition/twin";
import { useSheetOpen } from "../../src/ui/app-toast";
import { FittingPlusMenu, PLUS_BADGE_COLOR, PlusMark } from "../../src/ui/fitting-plus-menu";
import { CompassIcon, HeartIcon, HomeIcon, PersonIcon } from "../../src/ui/line-icon";
import { TwinFace } from "../../src/ui/twin-face";
import { useFeedOn } from "../../src/ui/use-feed-on";
import { useWishlistAccess } from "../../src/ui/use-wishlist-access";
import { Text } from "../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

/** 피팅룸 얼굴 원 지름과 탭 막대 위로 솟는 높이 */
const FACE = 52;
const RISE = 20;
/** 탭 단추 위 안쪽 여백(탭 단추 기본 5)과 아이콘 칸 폭(기본 31) */
const ITEM_PAD = 5;
const ICON_WIDTH = 31;
const CLIP = FACE - 6;
/** + 배지 누르는 영역(32)과 얼굴 원 기준 자리. 와이어프레임 v31 처럼 원 오른쪽 위 테두리에 걸친다 */
const BADGE_HIT = 32;
const BADGE_RIGHT_OUT = 6;
const BADGE_TOP_OUT = 12;
/** 「피팅룸 + 메뉴」 카드 아랫변을 탭 막대 윗변에서 띄울 거리 */
const MENU_ABOVE_BAR = 39;

/**
 * 2차 출시 범위에서만 보이는 하단 탭을 칸마다 고른다. 탭 배열은 이 한 곳에서 정한다.
 * 「탐색」 은 피드가 열렸을 때(2차 출시 범위, 로그인, 피드 스위치)만 보인다.
 * 「찜」 은 2차 출시 범위에 로그인했고 찜 스위치가 켜졌을 때만 보인다. wishKnown 은 찜 판정을 한 번이라도 받았는지다.
 */
function useSecondTabs(recheck: unknown): { explore: boolean; wish: boolean; wishKnown: boolean } {
  const explore = useFeedOn(recheck) === true;
  const wishlist = useWishlistAccess();
  return { explore, wish: wishlist.on, wishKnown: wishlist.known };
}

// 하단 탭은 1차 출시 범위에서 홈, 피팅룸, 마이 셋이다. 2차 출시 범위에서는 홈, 탐색, 피팅룸, 찜, 마이 순이다.
// 이름은 GLOSSARY.md 「탭과 칸」 을 따른다.
// 홈과 마이는 선 아이콘, 피팅룸은 고른 트윈의 얼굴 원이다. 트윈은 화면을 옮기거나 트윈을 바꿀 때마다 다시 읽는다.
// 아이콘을 비워 두면 빈 아이콘 글자(⏷)가 탭 이름에 붙으므로 세 탭 모두 아이콘을 준다.
// 피팅룸 얼굴 원은 늘 「코디」 칸을 연다. 피팅룸에 있는 동안 원 오른쪽 위에 + 배지를 두고, 누르면 「피팅룸 + 메뉴」 가 뜬다.
// 배지는 탭 단추 안에 넣지 않고 탭 막대 위에 따로 얹는다. 단추 안에 두면 탭 이름에 배지 이름이 섞이고 누름이 탭으로 번진다.
export default function TabsLayout() {
  const pathname = usePathname();
  const router = useRouter();
  const sheetOpen = useSheetOpen();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // 피팅룸 탭 얼굴 원은 대표 트윈의 저장한 헤어로 보인다.
  const [face, setFace] = useState<{ twin: PresetTwinKey; hair?: TwinHair } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [faceBox, setFaceBox] = useState<{ x: number; y: number; bottom: number } | null>(null);
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const faceRef = useRef<ComponentRef<typeof View>>(null);
  const inFitting = pathname.startsWith("/fitting");
  const secondTabs = useSecondTabs(pathname);

  // 찜 탭을 보는 동안 찜이 닫히면(로그아웃, 계정 전환, 스위치 꺼짐) 숨은 탭에 머물지 않게 홈으로 옮긴다.
  useEffect(() => {
    if (secondTabs.wishKnown && !secondTabs.wish && pathname === "/wish") router.replace("/home");
  }, [secondTabs.wishKnown, secondTabs.wish, pathname, router]);

  useEffect(() => {
    void loadFace().then(setFace, () => undefined);
  }, [pathname]);
  useEffect(() => onTwinChange(() => void loadFace().then(setFace, () => undefined)), []);
  useEffect(() => onTwinLookChange(() => void loadFace().then(setFace, () => undefined)), []);
  useEffect(() => {
    if (!inFitting) setMenuOpen(false);
  }, [inFitting]);

  // 얼굴 원 자리를 이 화면 기준으로 잰다. 창 크기, 지금 탭, 탭 수가 바뀌면 다시 잰다.
  const measureFace = useCallback(() => {
    rootRef.current?.measureInWindow((rootX, rootY, _w, rootHeight) => {
      faceRef.current?.measureInWindow((x, y, faceWidth) => {
        if (faceWidth > 0) setFaceBox({ x: x - rootX, y: y - rootY, bottom: rootHeight });
      });
    });
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(measureFace);
    return () => cancelAnimationFrame(frame);
  }, [measureFace, width, height, pathname, secondTabs.explore, secondTabs.wish]);

  const closeMenu = () => setMenuOpen(false);
  const addGarment = () => {
    closeMenu();
    router.navigate({ pathname: "/fitting/closet", params: { add: "1" } });
  };
  // 「룩북 만들기」 는 룩북 칸을 열어 책장의 「새 룩북」 카드와 같은 시트를 띄운다. 가입 전 처리도 룩북 칸이 한다.
  const newLookbook = () => {
    closeMenu();
    router.navigate({ pathname: "/fitting/lookbook", params: { new: "1" } });
  };

  return (
    <View ref={rootRef} style={styles.root}>
      <Tabs
        screenOptions={{
          tabBarActiveTintColor: INK,
          tabBarInactiveTintColor: SUB,
          tabBarStyle: StyleSheet.flatten([
            styles.bar,
            Platform.OS === "ios" && insets.bottom === 0 && styles.barHomeButton,
          ]),
          tabBarLabel: ({ focused, children }) => (
            <Text style={[styles.label, focused && styles.labelOn]}>{children}</Text>
          ),
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: "홈",
            tabBarIcon: ({ color }) => <HomeIcon color={color} testID="홈 아이콘" />,
          }}
        />
        <Tabs.Screen
          name="explore"
          listeners={({ navigation }: { navigation: { isFocused: () => boolean } }) => ({
            // 하단 「탐색」 을 누르면 늘 「추천」 칸부터다. 탭 화면은 마운트된 채 남아 새 reset 값으로 처음 칸을 알린다.
            // 탐색을 보는 중에 다시 눌렀으면 top 도 함께 보내 맨 위로 올린다.
            tabPress: (event) => {
              event.preventDefault();
              const reset = String(Date.now());
              const top = navigation.isFocused() ? { top: reset } : {};
              router.navigate({ pathname: "/explore", params: { reset, ...top } });
            },
          })}
          options={{
            title: "탐색",
            // 와이어프레임처럼 머리 줄 없이 검색창이 맨 위다. 화면 이름은 탐색 화면의 숨은 제목이 맡는다.
            headerShown: false,
            // href: null 은 숨긴 탭 주소를 홈으로 돌린다. 주소는 남겨 탐색 화면이 「지금은 탐색을 볼 수 없어요」 를 그리게 단추만 뺀다.
            ...(secondTabs.explore ? {} : { tabBarButton: () => null, tabBarItemStyle: { display: "none" as const } }),
            tabBarIcon: ({ color }) => <CompassIcon color={color} testID="탐색 아이콘" />,
          }}
        />
        <Tabs.Screen
          name="fitting"
          listeners={{
            tabPress: (event) => {
              event.preventDefault();
              setMenuOpen(false);
              router.navigate("/fitting/coordi");
            },
          }}
          options={{
            title: "피팅룸",
            tabBarIcon: () => (
              <View
                ref={faceRef}
                onLayout={measureFace}
                testID="피팅룸 트윈 얼굴"
                style={styles.face}
              >
                <View style={styles.faceClip}>
                  {face ? <TwinFace twinKey={face.twin} hair={face.hair} size={CLIP} /> : null}
                </View>
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="wish"
          options={{
            title: "찜",
            // href: null 은 숨긴 탭 주소로 들어오면 첫 탭으로 돌려보낸다. 판정 전 /wish 진입이 홈으로 튕기지 않게
            // 단추만 감추고, 열지 말아야 할 때는 찜 탭 화면이 스스로 홈으로 옮긴다.
            tabBarItemStyle: secondTabs.wish ? undefined : { display: "none" },
            tabBarIcon: ({ color }) => <HeartIcon color={color} testID="찜 아이콘" />,
          }}
        />
        <Tabs.Screen
          name="my"
          options={{
            title: "마이",
            tabBarIcon: ({ color }) => <PersonIcon color={color} testID="마이 아이콘" />,
          }}
        />
      </Tabs>
      <FittingPlusMenu
        visible={menuOpen && inFitting}
        bottom={faceBox ? faceBox.bottom - faceBox.y - RISE + MENU_ABOVE_BAR : 88 + insets.bottom}
        onClose={closeMenu}
        onAddGarment={addGarment}
        onNewLookbook={newLookbook}
      />
      {/* 피팅룸 화면 안 시트(「내 코디」, 「코디 메뉴」 등)가 열려 있으면 배지가 시트 위에 겹치지 않게 숨긴다 */}
      {inFitting && faceBox && !sheetOpen ? (
        <Pressable
          role="button"
          aria-label="피팅룸 + 메뉴 열기"
          aria-expanded={menuOpen}
          onPress={() => setMenuOpen((open) => !open)}
          style={[
            styles.badgeHit,
            {
              left: faceBox.x + FACE + BADGE_RIGHT_OUT - BADGE_HIT,
              top: faceBox.y - BADGE_TOP_OUT,
            },
          ]}
        >
          <View style={[styles.badge, menuOpen && styles.badgeOpen]}>
            <PlusMark color="#fff" size={12} stroke={2.4} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { backgroundColor: "#fff", borderTopColor: LINE, overflow: "visible" },
  // 홈 버튼이 있는 아이폰은 아래 안전 영역이 0 이라 탭 이름이 화면 끝에 붙는다. 막대 기본 높이 49 아래에 6 을 더 둔다.
  barHomeButton: { height: 55, paddingBottom: 6 },
  label: { marginTop: 2, fontSize: 11, lineHeight: 14, fontWeight: "500", color: SUB },
  labelOn: { fontWeight: "600", color: INK },
  // 흰 2px 한 겹과 바깥 line 1px 테두리. 원 윗변이 탭 막대 위로 RISE 만큼 나온다.
  face: {
    position: "absolute",
    top: -(RISE + ITEM_PAD),
    left: (ICON_WIDTH - FACE) / 2,
    width: FACE,
    height: FACE,
    padding: 2,
    borderRadius: FACE / 2,
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: "#fff",
  },
  faceClip: { flex: 1, overflow: "hidden", borderRadius: CLIP / 2, backgroundColor: "#EFEDEA" },
  badgeHit: {
    position: "absolute",
    zIndex: 31,
    width: BADGE_HIT,
    height: BADGE_HIT,
    alignItems: "center",
    justifyContent: "center",
  },
  // 20 원과 바깥 흰 2px 테두리. 메뉴가 열리면 45도 돌아 X 처럼 보인다.
  badge: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: PLUS_BADGE_COLOR,
  },
  badgeOpen: { transform: [{ rotate: "45deg" }] },
});

async function loadFace(): Promise<{ twin: PresetTwinKey; hair?: TwinHair }> {
  const twin = await loadCurrentTwin();
  const { hair } = await loadTwinParams(twin);
  return { twin, hair };
}
