import type { PresetTwinKey, TwinHair } from "@nuno/twin";
import { Tabs, usePathname, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  loadCurrentTwin,
  loadTwinParams,
  onTwinChange,
  onTwinLookChange,
} from "../../src/composition/twin";
import { useSheetOpen } from "../../src/ui/app-toast";
import { FittingPlusMenu, PLUS_BADGE_COLOR, PlusMark } from "../../src/ui/fitting-plus-menu";
import { HomeIcon, PersonIcon } from "../../src/ui/line-icon";
import { twinAssetsFor } from "../../src/ui/twin-assets";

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

// 하단 탭은 홈, 피팅룸, 마이 셋이다. 이름은 GLOSSARY.md 「탭과 칸」 을 따른다.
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

  useEffect(() => {
    void loadFace().then(setFace, () => undefined);
  }, [pathname]);
  useEffect(() => onTwinChange(() => void loadFace().then(setFace, () => undefined)), []);
  useEffect(
    () => onTwinLookChange(() => void loadFace().then(setFace, () => undefined)),
    [],
  );
  useEffect(() => {
    if (!inFitting) setMenuOpen(false);
  }, [inFitting]);

  // 얼굴 원 자리를 이 화면 기준으로 잰다. 창 크기나 탭이 바뀌면 다시 잰다.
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
  }, [measureFace, width, height, pathname]);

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
          tabBarStyle: styles.bar,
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
                  {face ? (
                    <Image
                      source={twinAssetsFor(face.twin, face.hair).base}
                      style={styles.faceImage}
                    />
                  ) : null}
                </View>
              </View>
            ),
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
  // 기본 사진의 얼굴이 원 가운데 오도록 크게 키워 위쪽을 보인다.
  faceImage: {
    width: CLIP * 4.48,
    height: CLIP * 6,
    marginLeft: -CLIP * 1.74,
    marginTop: -CLIP * 0.32,
  },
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
