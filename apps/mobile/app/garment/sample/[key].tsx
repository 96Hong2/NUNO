import { isSampleGarmentKey, SAMPLE_GARMENTS } from "@nuno/outfit";
import { formatFollowCount } from "@nuno/social";
import { UNWISH_FAILED, UNWISHED, WISH_FAILED, WISHED } from "@nuno/wishlist";
import { categoryLabel, type ClosetKey, type GarmentCategory } from "@nuno/wardrobe";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { findSampleInCloset, keepSamplesInCloset } from "../../../src/composition/lookbook";
import { wearSamples } from "../../../src/composition/outfit";
import { moveToCloset, onClosetChange } from "../../../src/composition/wardrobe";
import { loadWishState, onWishlistChange, setWished, type WishState } from "../../../src/composition/wishlist";
import { useAppToast } from "../../../src/ui/app-toast";
import { useClosetSlotGuard } from "../../../src/ui/closet-slot-sheets";
import { withObject } from "../../../src/ui/korean-particle";
import { HeartIcon } from "../../../src/ui/line-icon";
import { OverlayFooter, OverlayHeader } from "../../../src/ui/overlay-screen";
import { pressedState } from "../../../src/ui/pressed-state";
import { SAMPLE_GARMENT_IMAGES } from "../../../src/ui/sample-assets";
import { Text } from "../../../src/ui/text";
import { useLatestSend } from "../../../src/ui/use-latest-send";

/** 아래 단추 묶음을 재기 전에 쓰는 알림 높이 */
const FOOTER_FALLBACK = 90;

type Owned = { garmentId: string; closet: ClosetKey } | null;

// 기본 제공 옷 상세: 룩 입은 옷 시트에서 기본 제공 옷 줄을 누르면 연다.
// 그림, 이름, 종류를 보이고, 가격, 브랜드, 판매처 링크는 없어 그리지 않는다.
// 찜이 열렸으면 이름 줄 오른쪽에 하트와 찜한 사람 수를 둔다. 찜은 옷장 「담은 옷」 과 다른 목록이다.
// 아래 왼쪽 「옷장에 담기」 는 「담은 옷」 칸에 넣고, 이미 옷장에 있으면 「옷장에 있어요」 다.
// 오른쪽 「트윈에 입혀 보기」 는 이 옷을 지금 코디에 입히고 「코디」 를 연다.
export default function SampleGarmentScreen() {
  const { key = "" } = useLocalSearchParams<{ key: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const slots = useClosetSlotGuard();
  // 「옷장에 담기」 를 빠르게 두 번 눌러도 칸 검사와 담기를 한 번만 한다.
  const keeping = useRef(false);
  const [owned, setOwned] = useState<Owned | undefined>(undefined);
  const [footerHeight, setFooterHeight] = useState(FOOTER_FALLBACK);
  // 찜이 닫혔으면(1차 출시, 로그아웃, 스위치 꺼짐) null 이고 하트를 그리지 않는다.
  const [wish, setWish] = useState<WishState | null>(null);
  const wishReads = useRef(0);
  const overFooter = { bottom: footerHeight + 8 };

  const reload = useCallback(async () => {
    setOwned(await findSampleInCloset(key));
  }, [key]);
  useFocusEffect(
    useCallback(() => {
      void reload();
      return onClosetChange(() => void reload());
    }, [reload]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!isSampleGarmentKey(key)) return undefined;
      // 겹쳐 읽으면 마지막에 시작한 읽기만 쓴다.
      const read = () => {
        const turn = ++wishReads.current;
        const show = (next: WishState | null) => {
          if (turn === wishReads.current) setWish(next);
        };
        void loadWishState("sample", key).then(show, () => show(null));
      };
      read();
      return onWishlistChange(read);
    }, [key]),
  );

  const heart = useLatestSend<WishState>(wish ?? { wished: false, count: 0 }, wish, {
    isOn: (value) => value.wished,
    send: (on) => setWished("sample", key, on),
    onSent: (value) => toast.show(value.wished ? WISHED : UNWISHED, [], overFooter),
    onFailed: (value) => toast.show(value.wished ? WISH_FAILED : UNWISH_FAILED, [], overFooter),
  });
  const toggleWish = () =>
    heart.change((now) => ({ wished: !now.wished, count: Math.max(0, now.count + (now.wished ? -1 : 1)) }));

  const close = () => (router.canGoBack() ? router.back() : router.replace("/fitting/closet"));

  if (!isSampleGarmentKey(key)) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.missing}>이 옷을 찾지 못했어요</Text>
        <Pressable role="button" onPress={close}>
          <Text style={styles.link}>돌아가기</Text>
        </Pressable>
      </View>
    );
  }
  const sample = SAMPLE_GARMENTS[key];
  const category: GarmentCategory = sample.category;

  const toCloset = (closet: ClosetKey) => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate({ pathname: "/fitting/closet", params: { closet } });
  };

  const moveToMine = async (garmentId: string) => {
    await moveToCloset([garmentId], "mine");
    toast.show(
      `${withObject(sample.name)} 내 옷으로 옮겼어요`,
      [{ label: "옷장에서 보기", onPress: () => toCloset("mine") }],
      overFooter,
    );
  };

  const keep = async () => {
    try {
      const result = await keepSamplesInCloset([
        { sampleKey: key, name: sample.name, category, image: SAMPLE_GARMENT_IMAGES[key] },
      ]);
      await reload();
      const garmentId = result.addedIds[0];
      if (!garmentId) {
        toast.show("이미 옷장에 있어요", [], overFooter);
        return;
      }
      toast.show(
        `${withObject(sample.name)} 담은 옷에 추가했어요`,
        [
          { label: "이미 가진 옷", onPress: () => void moveToMine(garmentId) },
          { label: "옷장에서 보기", onPress: () => toCloset("wanted") },
        ],
        overFooter,
      );
    } catch {
      toast.show("옷장에 담지 못했어요. 다시 눌러 주세요", [], overFooter);
    }
  };

  // 옷장 칸이 가득 차면 담지 않고 「옷장 N칸이 다 찼어요」 를 연다.
  const keepIfRoom = async () => {
    if (keeping.current) return;
    keeping.current = true;
    try {
      await slots.guard(1, keep);
    } finally {
      keeping.current = false;
    }
  };

  const wear = async () => {
    await wearSamples([key]);
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/fitting/coordi");
    toast.show("트윈에 입혔어요");
  };

  const showOwned = (current: NonNullable<Owned>) => {
    if (current.closet === "mine") {
      toast.show("이미 내 옷에 있어요", [], overFooter);
      return;
    }
    toast.show(
      "이미 담은 옷에 있어요",
      [{ label: "내 옷으로 옮기기", onPress: () => void moveToMine(current.garmentId) }],
      overFooter,
    );
  };

  return (
    <View testID="sample-garment" style={styles.screen}>
      <OverlayHeader onBack={close} />
      <ScrollView contentContainerStyle={{ paddingBottom: footerHeight + 24 }}>
        <View style={styles.photo}>
          <Image source={SAMPLE_GARMENT_IMAGES[key]} resizeMode="contain" style={styles.image} />
        </View>
        <View style={styles.info}>
          <View style={styles.nameRow}>
            <Text role="heading" aria-level={1} style={styles.name}>
              {sample.name}
            </Text>
            {wish ? (
              <Pressable
                role="button"
                aria-label={heart.state.wished ? "찜 해제" : "찜하기"}
                {...pressedState(heart.state.wished)}
                onPress={toggleWish}
                style={styles.wish}
              >
                <HeartIcon color="#B8233F" filled={heart.state.wished} size={22} hole="#FCFBFA" />
                <Text testID="wish-count" style={styles.wishCount}>
                  {formatFollowCount(heart.state.count)}
                </Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.fact}>
            <Text style={styles.factLabel}>종류</Text>
            <Text style={styles.factValue}>{categoryLabel(category)}</Text>
          </View>
        </View>
      </ScrollView>

      <OverlayFooter
        style={styles.footer}
        onLayout={(event) => setFooterHeight(Math.round(event.nativeEvent.layout.height))}
      >
        <View style={styles.footerRow}>
          {owned === undefined ? (
            <View style={styles.half} />
          ) : (
            <Pressable
              role="button"
              onPress={() => (owned ? showOwned(owned) : void keepIfRoom())}
              style={styles.half}
            >
              <Text style={styles.halfLabel}>{owned ? "옷장에 있어요" : "옷장에 담기"}</Text>
            </Pressable>
          )}
          <Pressable
            role="button"
            onPress={() => void wear()}
            style={StyleSheet.flatten([styles.half, styles.wear])}
          >
            <Text style={[styles.halfLabel, styles.wearLabel]}>트윈에 입혀 보기</Text>
          </Pressable>
        </View>
      </OverlayFooter>
      {slots.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FCFBFA" },
  center: { alignItems: "center", justifyContent: "center", gap: 12 },
  missing: { fontSize: 16, color: "#5F5C56" },
  link: { fontSize: 15, fontWeight: "700", color: "#151314" },
  photo: { aspectRatio: 1, backgroundColor: "#F2F1EF", padding: 24 },
  image: { width: "100%", height: "100%" },
  info: { padding: 20, gap: 10 },
  name: { flex: 1, fontSize: 20, fontWeight: "700", color: "#151314" },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  wish: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: 4 },
  wishCount: { fontSize: 14, fontWeight: "600", color: "#151314" },
  fact: { flexDirection: "row", gap: 12 },
  factLabel: { width: 52, fontSize: 14, color: "#5F5C56" },
  factValue: { fontSize: 14, color: "#151314" },
  // 화면 바탕을 깔아 뒤의 글자가 단추 사이로 비치지 않게 한다.
  footer: { position: "absolute", left: 0, right: 0, bottom: 0 },
  footerRow: { flexDirection: "row", gap: 8 },
  half: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 16,
    borderRadius: 14,
    backgroundColor: "#F2F1EF",
  },
  halfLabel: { fontSize: 16, fontWeight: "700", color: "#151314" },
  wear: { backgroundColor: "#151314" },
  wearLabel: { color: "#fff" },
});
