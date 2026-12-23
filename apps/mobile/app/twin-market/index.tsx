import {
  CART_ADDED,
  CART_REMOVED,
  cartLine,
  cartTotal,
  MARKET_BUY,
  MARKET_CLOSED,
  MARKET_COMPARE,
  MARKET_COMPARE_OFF,
  MARKET_EMPTY_LIST,
  MARKET_LOAD_FAILED,
  MARKET_TABS,
  MARKET_TITLE,
  MARKET_TRYING,
  MARKET_TRY_RESET,
  MARKET_TRY_RESET_DONE,
  marketCardButton,
  type MarketItem,
  type MarketItemKind,
} from "@nuno/market";
import {
  presetTwin,
  type PresetTwinKey,
  type TwinHair,
  type TwinMakeup,
  type TwinParams,
} from "@nuno/twin";
import { UNWISH_FAILED, UNWISHED, WISH_FAILED, WISHED_MARKET } from "@nuno/wishlist";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  addToCart,
  isDefaultItem,
  loadMarket,
  marketItemName,
  removeFromCart,
  type MarketState,
} from "../../src/composition/market";
import { loadCurrentTwin, loadTwinParams } from "../../src/composition/twin";
import {
  loadWishlist,
  loadWishlistAccess,
  onWishlistChange,
  setWished,
} from "../../src/composition/wishlist";
import { useAppToast } from "../../src/ui/app-toast";
import { CartButton } from "../../src/ui/cart-button";
import { HeartIcon } from "../../src/ui/line-icon";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { pressedState } from "../../src/ui/pressed-state";
import { Spinner } from "../../src/ui/spinner";
import { TwinFigure } from "../../src/ui/twin-figure";
import { TwinStyleThumb } from "../../src/ui/twin-style-thumb";
import { TwinSwitchSheet } from "../../src/ui/twin-switch-sheet";
import { Text } from "../../src/ui/text";
import { useLatestSend } from "../../src/ui/use-latest-send";
import { useShownEffect } from "../../src/ui/use-shown-effect";

const INK = "#151314";
const SUB = "#5F5C56";
const CARD = "#F6F5F3";
const CHERRY = "#B8233F";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; market: MarketState }
  | { kind: "closed" }
  | { kind: "failed" };

interface Viewing {
  twinKey: PresetTwinKey;
  params: TwinParams;
}

/** 입어 보는 상품. 저장하지 않고 이 화면에서만 무대 트윈에 얹는다 */
type Trying = Partial<Record<MarketItemKind, string>>;

/**
 * 트윈 마켓. 헤어와 메이크업 카드를 눌러 무대 트윈에 입어 보고, 「담기」 로 장바구니에 담는다.
 * 무대 트윈은 처음에 대표 트윈이고, 「<트윈 이름> ▾」 로 바꿔도 대표 트윈은 그대로다.
 * 찜이 열렸으면 카드 그림 오른쪽 위 하트로 찜하고, 머리 줄 「찜 목록」 이 찜 탭 「꾸미기」 칸을 연다.
 * 주소 값 kind(hair, makeup)를 받으면 그 칩을 켠 채 연다.
 */
export default function TwinMarketScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const { kind: kindParam } = useLocalSearchParams<{ kind?: string }>();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [tab, setTab] = useState<MarketItemKind>(kindParam === "makeup" ? "makeup" : "hair");
  // 찜한 상품 ID. 찜이 닫혔으면 null 이고 하트를 그리지 않는다.
  const [wishes, setWishes] = useState<Set<string> | null>(null);
  const wishReads = useRef(0);
  const [trying, setTrying] = useState<Trying>({});
  // 「전후 비교」 를 눌러 입어 보기 전 모습을 보는 중인지
  const [comparing, setComparing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    void loadMarket().then((market) =>
      setLoad((now) =>
        market === "closed"
          ? { kind: "closed" }
          : market
            ? { kind: "ready", market }
            : // 다시 읽기가 실패하면 보던 상품을 그대로 둔다.
              now.kind === "ready"
              ? now
              : { kind: "failed" },
      ),
    );
  }, []);
  // 장바구니에서 사고 돌아오면 보유와 장바구니를 다시 읽는다.
  useShownEffect(reload);
  useEffect(() => {
    if (kindParam === "hair" || kindParam === "makeup") setTab(kindParam);
  }, [kindParam]);
  useFocusEffect(
    useCallback(() => {
      // 겹쳐 읽으면 마지막에 시작한 읽기만 쓴다.
      const read = async () => {
        const turn = ++wishReads.current;
        const access = await loadWishlistAccess();
        const items = access.styles ? await loadWishlist() : null;
        if (turn !== wishReads.current) return;
        setWishes(
          items
            ? new Set(items.filter((item) => item.kind === "market").map((item) => item.key))
            : null,
        );
      };
      void read();
      return onWishlistChange(() => void read());
    }, []),
  );

  const openWishes = () => {
    if (router.canDismiss()) router.dismissAll();
    router.navigate({ pathname: "/wish", params: { tab: "market" } });
  };
  const showSeq = useRef(0);
  const show = useCallback(async (twinKey: PresetTwinKey) => {
    const seq = ++showSeq.current;
    const params = await loadTwinParams(twinKey);
    if (seq === showSeq.current) setViewing({ twinKey, params });
  }, []);
  useEffect(() => {
    void loadCurrentTwin().then(show);
  }, [show]);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/fitting/twin"));
  const openCart = () => router.push("/twin-market/cart");

  const pickTwin = (key: PresetTwinKey) => {
    setPicking(false);
    // 다른 트윈의 기본 머리가 입어 보던 헤어일 수 있어 입어 보기를 비운다.
    setTrying({});
    setComparing(false);
    void show(key);
  };

  const toggleTry = (item: MarketItem) => {
    setComparing(false);
    setTrying((current) => ({
      ...current,
      [item.kind]: current[item.kind] === item.id ? undefined : item.id,
    }));
  };

  const pickTab = (key: MarketItemKind) => {
    setComparing(false);
    setTab(key);
  };

  // 장바구니와 찜은 그대로 두고 입어 보는 상품만 모두 벗긴다
  const resetTry = () => {
    setComparing(false);
    setTrying({});
    toast.show(MARKET_TRY_RESET_DONE);
  };

  const toggleCart = async (item: MarketItem, inCart: boolean) => {
    if (busy) return;
    setBusy(item.id);
    try {
      if (inCart) await removeFromCart([item.id]);
      else await addToCart(item.id);
      setLoad((current) =>
        current.kind === "ready"
          ? {
              kind: "ready",
              market: {
                ...current.market,
                cart: inCart
                  ? current.market.cart.filter((id) => id !== item.id)
                  : [...current.market.cart, item.id],
              },
            }
          : current,
      );
      toast.show(inCart ? CART_REMOVED : CART_ADDED);
    } finally {
      setBusy(null);
    }
  };

  const market = load.kind === "ready" ? load.market : null;
  const items = market?.items ?? [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const codeOf = (kind: MarketItemKind) => {
    const id = trying[kind];
    return id ? byId.get(id)?.code : undefined;
  };
  const hasTry = Object.values(trying).some((id) => id !== undefined);
  const stageParams: TwinParams | null = viewing
    ? comparing || !hasTry
      ? viewing.params
      : (() => {
          const hairCode = codeOf("hair");
          const makeupCode = codeOf("makeup");
          const tryingDefault =
            hairCode !== undefined &&
            isDefaultItem({ kind: "hair", code: hairCode }, viewing.twinKey);
          return {
            ...viewing.params,
            hair: hairCode
              ? tryingDefault
                ? undefined
                : (hairCode as TwinHair)
              : viewing.params.hair,
            makeup: makeupCode ? (makeupCode as TwinMakeup) : viewing.params.makeup,
          };
        })()
    : null;
  const sum = cartTotal(market?.cart ?? [], items);
  const shown = items.filter((item) => item.kind === tab);

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title={MARKET_TITLE}
        onBack={back}
        right={
          load.kind === "closed" ? undefined : (
            <View style={styles.headerRight}>
              {wishes ? (
                <Pressable
                  role="button"
                  aria-label="찜 목록"
                  onPress={openWishes}
                  style={styles.iconButton}
                >
                  <HeartIcon color={wishes.size > 0 ? CHERRY : INK} filled={wishes.size > 0} />
                </Pressable>
              ) : null}
              <CartButton onPress={openCart} />
            </View>
          )
        }
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.stage}>
          {viewing && stageParams ? (
            <TwinFigure
              twinKey={viewing.twinKey}
              params={stageParams}
              testID="market-figure"
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {viewing ? (
            <Pressable
              role="button"
              aria-label={`트윈 고르기, 지금 ${presetTwin(viewing.twinKey).name}`}
              hitSlop={7}
              onPress={() => setPicking(true)}
              style={styles.twinChip}
            >
              <Text style={styles.twinChipLabel}>{`${presetTwin(viewing.twinKey).name} ▾`}</Text>
            </Pressable>
          ) : null}
          {viewing && hasTry ? (
            <View style={styles.stageActions}>
              <Pressable
                role="button"
                {...pressedState(comparing)}
                hitSlop={{ top: 7, bottom: 7 }}
                onPress={() => setComparing((on) => !on)}
                style={styles.stagePill}
              >
                <Text style={styles.stagePillLabel}>
                  {comparing ? MARKET_COMPARE_OFF : MARKET_COMPARE}
                </Text>
              </Pressable>
              <Pressable role="button" hitSlop={{ top: 7, bottom: 7 }} onPress={resetTry} style={styles.stagePill}>
                <Text style={styles.stagePillLabel}>{MARKET_TRY_RESET}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        <View role="tablist" style={[styles.chips, load.kind === "closed" && styles.hidden]}>
          {MARKET_TABS.map(({ key, label }) => {
            const on = key === tab;
            return (
              <Pressable
                key={key}
                role="tab"
                aria-selected={on}
                onPress={() => pickTab(key)}
                style={[styles.chip, on && styles.chipOn]}
              >
                <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {load.kind === "loading" ? (
          <Spinner aria-label="트윈 마켓을 불러오는 중" color={INK} />
        ) : null}
        {load.kind === "closed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>{MARKET_CLOSED}</Text>
            <Pressable role="button" onPress={back} style={styles.retry}>
              <Text style={styles.retryLabel}>돌아가기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>{MARKET_LOAD_FAILED}</Text>
            <Pressable role="button" onPress={reload} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {market && shown.length === 0 ? (
          <Text style={styles.missingText}>{MARKET_EMPTY_LIST}</Text>
        ) : null}
        {viewing && market ? (
          <View style={styles.grid}>
            {shown.map((item) => {
              const name = marketItemName(item);
              const inCart = market.cart.includes(item.id);
              const isDefault = isDefaultItem(item, viewing.twinKey);
              const button = marketCardButton(item, { inCart, isDefault });
              const on = trying[item.kind] === item.id;
              return (
                <View key={item.id} style={styles.card}>
                  <View>
                    <Pressable
                      role="button"
                      aria-label={on ? `${name}, ${MARKET_TRYING}` : `${name} 입어 보기`}
                      {...pressedState(on)}
                      onPress={() => toggleTry(item)}
                      style={[styles.thumbRing, on && styles.thumbOn]}
                    >
                      <TwinStyleThumb
                        twinKey={viewing.twinKey}
                        hair={
                          item.kind === "hair"
                            ? isDefault
                              ? undefined
                              : (item.code as TwinHair)
                            : viewing.params.hair
                        }
                        makeup={item.kind === "makeup" ? (item.code as TwinMakeup) : undefined}
                        size={THUMB}
                        zoom={item.kind === "hair" ? "head" : "face"}
                      />
                      {on ? (
                        <View style={styles.tryTag} pointerEvents="none">
                          <Text style={styles.tryTagText}>{MARKET_TRYING}</Text>
                        </View>
                      ) : null}
                    </Pressable>
                    {wishes ? <CardHeart id={item.id} name={name} wishes={wishes} /> : null}
                  </View>
                  <Text numberOfLines={1} style={styles.cardName}>
                    {name}
                  </Text>
                  {button === "기본" ? null : (
                    <Text style={styles.cardPrice}>{`${item.priceGold}골드`}</Text>
                  )}
                  {button === "담기" || button === "담았어요" ? (
                    <Pressable
                      role="button"
                      aria-label={`${name} ${button}`}
                      disabled={busy === item.id}
                      hitSlop={6}
                      onPress={() => void toggleCart(item, inCart)}
                      style={[styles.cardButton, inCart && styles.cardButtonOn]}
                    >
                      <Text style={[styles.cardButtonLabel, inCart && styles.cardButtonLabelOn]}>
                        {button}
                      </Text>
                    </Pressable>
                  ) : (
                    <View
                      aria-label={`${name} ${button}`}
                      style={[styles.cardButton, styles.cardButtonOff]}
                    >
                      <Text style={styles.cardButtonLabelOff}>{button}</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
      {/* 담은 것을 아직 모르면 「비어 있어요」 라고 하지 않는다 */}
      {market === null ? null : (
        <OverlayFooter row style={styles.footer}>
          <Text style={styles.footerLine}>{cartLine(sum.count, sum.total)}</Text>
          {sum.count > 0 ? (
            <Pressable role="button" onPress={openCart} style={styles.buy}>
              <Text style={styles.buyLabel}>{MARKET_BUY}</Text>
            </Pressable>
          ) : null}
        </OverlayFooter>
      )}
      {viewing ? (
        <TwinSwitchSheet
          visible={picking}
          title="트윈 고르기"
          current={viewing.twinKey}
          onPick={pickTwin}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

const THUMB = 76;

/** 상품 카드의 찜 하트. 카드마다 따로 보내 여러 개를 이어 눌러도 모두 찜한다 */
function CardHeart({ id, name, wishes }: { id: string; name: string; wishes: ReadonlySet<string> }) {
  const toast = useAppToast();
  const { state: on, change } = useLatestSend(wishes.has(id), wishes, {
    isOn: (value) => value,
    send: (value) => setWished("market", id, value),
    onSent: (value) => toast.show(value ? WISHED_MARKET : UNWISHED),
    onFailed: (value) => toast.show(value ? WISH_FAILED : UNWISH_FAILED),
  });
  return (
    <Pressable
      role="button"
      aria-label={on ? `${name} 찜 해제` : `${name} 찜하기`}
      {...pressedState(on)}
      hitSlop={8}
      onPress={() => change((now) => !now)}
      style={styles.cardHeart}
    >
      <HeartIcon color={CHERRY} filled={on} size={16} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  hidden: { display: "none" },
  body: { paddingBottom: 24 },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerRight: { flexDirection: "row", alignItems: "center" },
  cardHeart: {
    position: "absolute",
    top: -4,
    right: -6,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#EEEAE6",
  },
  stage: { height: 300, marginTop: 4, marginHorizontal: 16, borderRadius: 14, overflow: "hidden" },
  twinChip: {
    position: "absolute",
    left: 12,
    top: 12,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(252,252,252,0.92)",
  },
  twinChipLabel: { fontSize: 15, fontWeight: "700", color: INK },
  stageActions: { position: "absolute", right: 12, bottom: 12, flexDirection: "row", gap: 6 },
  stagePill: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(252,252,252,0.92)",
  },
  stagePillLabel: { fontSize: 13, fontWeight: "600", color: INK },
  chips: { flexDirection: "row", gap: 8, marginTop: 16, paddingHorizontal: 16 },
  chip: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CARD,
  },
  chipOn: { backgroundColor: INK },
  chipLabel: { fontSize: 14, fontWeight: "600", color: INK },
  chipLabelOn: { color: "#fff" },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 18,
    marginTop: 16,
    paddingHorizontal: 8,
  },
  card: { width: "33.33%", alignItems: "center", gap: 4 },
  thumbRing: {
    borderRadius: THUMB / 2 + 4,
    borderWidth: 2,
    borderColor: "transparent",
    padding: 2,
  },
  thumbOn: { borderColor: CHERRY },
  tryTag: {
    position: "absolute",
    bottom: -6,
    alignSelf: "center",
    paddingHorizontal: 6,
    height: 18,
    borderRadius: 9,
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  tryTagText: { fontSize: 10, fontWeight: "700", color: "#fff" },
  cardName: { marginTop: 4, fontSize: 13, fontWeight: "600", color: INK },
  cardPrice: { fontSize: 12, color: SUB },
  cardButton: {
    marginTop: 2,
    height: 30,
    minWidth: 72,
    paddingHorizontal: 12,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  cardButtonOn: { backgroundColor: "#fff", borderWidth: 1, borderColor: INK },
  cardButtonOff: { backgroundColor: CARD },
  cardButtonLabel: { fontSize: 13, fontWeight: "700", color: "#fff" },
  cardButtonLabelOn: { color: INK },
  cardButtonLabelOff: { fontSize: 13, fontWeight: "600", color: SUB },
  missing: { alignItems: "center", gap: 12, marginTop: 24 },
  missingText: { marginTop: 24, textAlign: "center", fontSize: 14, color: SUB },
  retry: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 10,
    justifyContent: "center",
    backgroundColor: CARD,
  },
  retryLabel: { fontSize: 14, fontWeight: "600", color: INK },
  footer: { alignItems: "center", justifyContent: "space-between" },
  footerLine: { flex: 1, fontSize: 15, fontWeight: "600", color: INK },
  buy: {
    height: 48,
    paddingHorizontal: 22,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  buyLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
});
