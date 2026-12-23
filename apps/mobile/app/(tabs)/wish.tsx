import {
  CART_ADDED,
  CART_REMOVED,
  marketCardButton,
  type MarketItem,
} from "@nuno/market";
import { isSampleGarmentKey, SAMPLE_GARMENTS } from "@nuno/outfit";
import type { PresetTwinKey, TwinHair, TwinMakeup } from "@nuno/twin";
import {
  isSampleWishKey,
  UNWISH_FAILED,
  UNWISHED,
  WISH_EMPTY_ITEMS,
  WISH_EMPTY_ITEMS_NOTE,
  WISH_EMPTY_STYLES,
  WISH_EMPTY_STYLES_NOTE,
  WISH_GO_MARKET,
  WISH_LOAD_FAILED,
  WISH_SAMPLE_GROUP,
  WISH_TITLE,
  wishTabLabel,
  type WishItem,
  type WishKind,
} from "@nuno/wishlist";
import { Tabs, useLocalSearchParams, useRouter, useScrollToTop } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addToCart,
  isDefaultItem,
  loadMarket,
  marketItemName,
  removeFromCart,
} from "../../src/composition/market";
import { loadCurrentTwin } from "../../src/composition/twin";
import {
  loadWishlist,
  loadWishlistAccess,
  onWishlistChange,
  setWished,
} from "../../src/composition/wishlist";
import { useAppToast } from "../../src/ui/app-toast";
import { HeartIcon } from "../../src/ui/line-icon";
import { SAMPLE_GARMENT_IMAGES } from "../../src/ui/sample-assets";
import { Spinner } from "../../src/ui/spinner";
import { COLOR, SIZE, SPACE, TEXT } from "../../src/ui/theme";
import { TwinStyleThumb } from "../../src/ui/twin-style-thumb";
import { Text } from "../../src/ui/text";
import { useShownEffect } from "../../src/ui/use-shown-effect";

const CHERRY = "#B8233F";
const KIND_LABEL = { hair: "헤어", makeup: "메이크업" } as const;

interface StyleCard {
  item: MarketItem;
  inCart: boolean;
}

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; samples: WishItem[]; styles: StyleCard[] | null; twin: PresetTwinKey };

type Ready = Extract<Load, { kind: "ready" }>;

const wishId = (kind: WishKind, key: string) => `${kind}:${key}`;

/** 해제를 보내는 중인 것을 뺀 목록 */
function without(load: Ready, removing: ReadonlySet<string>): Ready {
  return {
    ...load,
    samples: load.samples.filter((item) => !removing.has(wishId("sample", item.key))),
    styles: load.styles?.filter((card) => !removing.has(wishId("market", card.item.id))) ?? null,
  };
}

/** before 에 있던 하나를 now 의 같은 자리에 되돌린다 */
function putBack<T>(now: T[], before: T[], isIt: (row: T) => boolean): T[] {
  const index = before.findIndex(isIt);
  const row = before[index];
  if (row === undefined || now.some(isIt)) return now;
  return [...now.slice(0, index), row, ...now.slice(index)];
}

/** 이 앱 실행 동안 마지막으로 본 칸 */
let lastTab: WishKind = "sample";

/**
 * 찜 탭(2차 출시). 머리 줄 「찜」, 탭 줄 「옷 N」, 「꾸미기 N」. 「옷」 은 찜한 기본 제공 옷 3열, 「꾸미기」 는
 * 찜한 트윈 마켓 상품 2열이다. 찜은 옷장 「담은 옷」 과 다른 목록이라 이 화면에는 「옷장에 담기」 가 없다.
 * 판매를 내린 꾸미기 상품은 그리지 않는다. 찜이 닫혔으면(1차 출시, 로그아웃, 스위치 꺼짐) 홈으로 옮긴다.
 */
export default function WishTabScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const insets = useSafeAreaInsets();
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<WishKind>(lastTab);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  // 찜을 보는 중에 하단 「찜」 을 다시 누르면 보던 칸의 맨 위로 간다.
  const scroll = useRef<ScrollViewInstance>(null);
  useScrollToTop(scroll);

  useEffect(() => {
    if (tabParam === "market" || tabParam === "sample") setTab(tabParam);
  }, [tabParam]);
  useEffect(() => {
    lastTab = tab;
  }, [tab]);

  // 해제를 보내는 중인 찜. 그 사이 다시 읽어도 목록에 되살리지 않는다.
  const removing = useRef(new Set<string>());
  const reads = useRef(0);
  const reload = useCallback(async () => {
    const turn = ++reads.current;
    const access = await loadWishlistAccess();
    if (!access.on) {
      router.replace("/home");
      return;
    }
    const [items, market, twin] = await Promise.all([
      loadWishlist(),
      access.styles ? loadMarket() : Promise.resolve(null),
      loadCurrentTwin(),
    ]);
    // 겹쳐 읽으면 마지막에 시작한 읽기만 쓴다.
    if (turn !== reads.current) return;
    if (!items) {
      // 다시 읽기가 실패하면 보던 목록을 그대로 둔다.
      setLoad((now) => (now.kind === "ready" ? now : { kind: "failed" }));
      return;
    }
    const samples = items.filter((item) => item.kind === "sample" && isSampleWishKey(item.key) && isSampleGarmentKey(item.key));
    let styles: StyleCard[] | null = null;
    if (access.styles && market && market !== "closed") {
      const byId = new Map(market.items.map((item) => [item.id, item]));
      styles = items.flatMap((wish) => {
        const item = wish.kind === "market" ? byId.get(wish.key) : undefined;
        return item ? [{ item, inCart: market.cart.includes(item.id) }] : [];
      });
    }
    setLoad(without({ kind: "ready", samples, styles, twin }, removing.current));
  }, [router]);

  useShownEffect(
    useCallback(() => {
      void reload();
      return onWishlistChange(() => void reload());
    }, [reload]),
  );

  /** 목록에서 바로 빼고 서버에 보낸다. 받지 않으면 그 하나만 있던 자리에 되돌린다 */
  const remove = async (kind: WishKind, key: string) => {
    if (load.kind !== "ready") return;
    const id = wishId(kind, key);
    const at = { samples: load.samples, styles: load.styles ?? [] };
    removing.current.add(id);
    setLoad((now) => (now.kind === "ready" ? without(now, removing.current) : now));
    const ok = await setWished(kind, key, false);
    removing.current.delete(id);
    if (!ok) {
      setLoad((now) => {
        if (now.kind !== "ready") return now;
        return kind === "sample"
          ? { ...now, samples: putBack(now.samples, at.samples, (item) => item.key === key) }
          : { ...now, styles: now.styles && putBack(now.styles, at.styles, (card) => card.item.id === key) };
      });
    }
    toast.show(ok ? UNWISHED : UNWISH_FAILED);
  };

  const toggleCart = async (card: StyleCard) => {
    if (load.kind !== "ready" || !load.styles) return;
    if (card.inCart) await removeFromCart([card.item.id]);
    else await addToCart(card.item.id);
    setLoad((now) =>
      now.kind === "ready" && now.styles
        ? {
            ...now,
            styles: now.styles.map((row) => (row.item.id === card.item.id ? { ...row, inCart: !card.inCart } : row)),
          }
        : now,
    );
    toast.show(card.inCart ? CART_REMOVED : CART_ADDED);
  };

  const openMarket = (kind?: MarketItem["kind"]) =>
    router.push(kind ? { pathname: "/twin-market", params: { kind } } : "/twin-market");

  const samples = load.kind === "ready" ? load.samples : [];
  const styles_ = load.kind === "ready" ? load.styles : null;
  const shownTab: WishKind = styles_ === null ? "sample" : tab;

  return (
    <View style={styles.screen}>
      <Tabs.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <Text role="heading" aria-level={1} style={styles.title}>
            {WISH_TITLE}
          </Text>
        </View>
        <View role="tablist" aria-label="찜 칸" style={styles.tabs}>
          {/* 읽기 전에는 칸을 그리지 않는다. 「옷 0」 이 먼저 보였다가 두 칸으로 바뀌면 누르려던 칸이 어긋난다 */}
          {(["sample", "market"] as const)
            .filter((kind) => load.kind === "ready" && (kind === "sample" || styles_ !== null))
            .map((kind) => {
              const on = kind === shownTab;
              const count = kind === "sample" ? samples.length : (styles_ ?? []).length;
              return (
                <Pressable
                  key={kind}
                  role="tab"
                  aria-selected={on}
                  onPress={() => setTab(kind)}
                  style={[styles.tab, on && styles.tabOn]}
                >
                  <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{wishTabLabel(kind, count)}</Text>
                </Pressable>
              );
            })}
        </View>
      </View>
      {load.kind === "loading" ? (
        <View style={styles.center}>
          <Spinner aria-label="찜 목록을 불러오는 중" color={COLOR.ink} />
        </View>
      ) : null}
      {load.kind === "failed" ? (
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>{WISH_LOAD_FAILED}</Text>
          <Pressable role="button" onPress={() => void reload()} style={styles.secondary}>
            <Text style={styles.secondaryLabel}>다시 불러오기</Text>
          </Pressable>
        </View>
      ) : null}
      {load.kind === "ready" && shownTab === "sample" ? (
        samples.length === 0 ? (
          <View testID="wish-empty-items" style={styles.center}>
            <Text style={styles.emptyTitle}>{WISH_EMPTY_ITEMS}</Text>
            <Text style={styles.emptyNote}>{WISH_EMPTY_ITEMS_NOTE}</Text>
          </View>
        ) : (
          <ScrollView ref={scroll} testID="wish-items" contentContainerStyle={styles.body}>
            <View style={styles.group}>
              <View style={styles.groupMark}>
                <Text style={styles.groupMarkText}>옷</Text>
              </View>
              <Text style={styles.groupName}>{WISH_SAMPLE_GROUP}</Text>
            </View>
            <View style={styles.grid3}>
              {samples.map((wish) => {
                const key = wish.key as keyof typeof SAMPLE_GARMENTS;
                const name = SAMPLE_GARMENTS[key].name;
                return (
                  <View key={wish.key} testID="wish-item-card" style={styles.cell3}>
                    <Pressable
                      role="button"
                      aria-label={`${name} 상세 보기`}
                      onPress={() => router.push({ pathname: "/garment/sample/[key]", params: { key: wish.key } })}
                      style={styles.itemPhoto}
                    >
                      <Image source={SAMPLE_GARMENT_IMAGES[key]} resizeMode="contain" style={styles.fill} />
                    </Pressable>
                    <Pressable
                      role="button"
                      aria-label={`${name} 찜 해제`}
                      hitSlop={6}
                      onPress={() => void remove("sample", wish.key)}
                      style={styles.heart}
                    >
                      <HeartIcon color={CHERRY} filled size={20} />
                    </Pressable>
                    <Text numberOfLines={1} style={styles.itemName}>
                      {name}
                    </Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        )
      ) : null}
      {load.kind === "ready" && shownTab === "market" && styles_ ? (
        styles_.length === 0 ? (
          <View testID="wish-empty-styles" style={styles.center}>
            <Text style={styles.emptyTitle}>{WISH_EMPTY_STYLES}</Text>
            <Text style={styles.emptyNote}>{WISH_EMPTY_STYLES_NOTE}</Text>
            <Pressable role="button" onPress={() => openMarket()} style={styles.secondary}>
              <Text style={styles.secondaryLabel}>{WISH_GO_MARKET}</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView ref={scroll} testID="wish-styles" contentContainerStyle={styles.body}>
            <View style={styles.grid2}>
              {styles_.map((card) => {
                const { item } = card;
                const name = marketItemName(item);
                const button = marketCardButton(item, {
                  inCart: card.inCart,
                  isDefault: isDefaultItem(item, load.twin),
                });
                return (
                  <View key={item.id} testID="wish-style-card" style={styles.cell2}>
                    <Pressable
                      role="button"
                      aria-label={`${name} 트윈 마켓에서 보기`}
                      onPress={() => openMarket(item.kind)}
                      style={styles.stylePhoto}
                    >
                      <TwinStyleThumb
                        twinKey={load.twin}
                        hair={item.kind === "hair" && button !== "기본" ? (item.code as TwinHair) : undefined}
                        makeup={item.kind === "makeup" ? (item.code as TwinMakeup) : undefined}
                        size={STYLE_THUMB}
                        zoom={item.kind === "hair" ? "head" : "face"}
                      />
                    </Pressable>
                    <Pressable
                      role="button"
                      aria-label={`${name} 찜 해제`}
                      hitSlop={6}
                      onPress={() => void remove("market", item.id)}
                      style={styles.heart}
                    >
                      <HeartIcon color={CHERRY} filled size={20} />
                    </Pressable>
                    <Text style={styles.styleKind}>{KIND_LABEL[item.kind]}</Text>
                    <Text numberOfLines={1} style={styles.itemName}>
                      {name}
                    </Text>
                    <View style={styles.priceRow}>
                      <Text style={styles.price}>
                        {button === "보유" || button === "기본" ? button : `${item.priceGold}골드`}
                      </Text>
                      {button === "담기" || button === "담았어요" ? (
                        <Pressable
                          role="button"
                          aria-label={`${name} ${button}`}
                          onPress={() => void toggleCart(card)}
                          style={[styles.cartButton, card.inCart && styles.cartButtonOn]}
                        >
                          <Text style={styles.cartLabel}>{button}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        )
      ) : null}
    </View>
  );
}

const STYLE_THUMB = 120;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  header: { backgroundColor: COLOR.canvas },
  headerRow: { height: SIZE.header, flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.gutter },
  title: { ...TEXT.screen, color: COLOR.ink },
  tabs: {
    flexDirection: "row",
    minHeight: 46,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.line,
    paddingHorizontal: 4,
  },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: COLOR.ink },
  tabLabel: { fontSize: 15, fontWeight: "600", color: COLOR.sub },
  tabLabelOn: { color: COLOR.ink, fontWeight: "700" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: COLOR.ink, textAlign: "center" },
  emptyNote: { fontSize: 14, color: COLOR.sub, textAlign: "center" },
  secondary: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: COLOR.neutral,
  },
  secondaryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  body: { padding: SPACE.gutter, paddingBottom: 32, gap: 12 },
  group: { flexDirection: "row", alignItems: "center", gap: 10 },
  groupMark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
  },
  groupMarkText: { fontSize: 12, fontWeight: "700", color: COLOR.ink },
  groupName: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  grid3: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cell3: { width: "31.8%" },
  itemPhoto: { aspectRatio: 1, borderRadius: 10, padding: 8, backgroundColor: "#F4F3F1" },
  fill: { width: "100%", height: "100%" },
  heart: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  itemName: { marginTop: 6, fontSize: 13, fontWeight: "600", color: COLOR.ink },
  grid2: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cell2: { width: "48%" },
  stylePhoto: {
    aspectRatio: 1,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.stage,
  },
  styleKind: { marginTop: 6, fontSize: 12, color: COLOR.sub },
  priceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  price: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  cartButton: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: COLOR.neutral },
  cartButtonOn: { backgroundColor: "#fff", borderWidth: 1, borderColor: COLOR.ink },
  cartLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
});
