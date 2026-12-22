import {
  CART_DELETE_SELECTED,
  CART_EMPTY_BODY,
  CART_EMPTY_LINE,
  CART_GO_MARKET,
  CART_NOTE,
  CART_REMOVED,
  CART_SELECT_ALL,
  CART_TITLE,
  cartBuyLabel,
  cartSelectedLabel,
  cartTotal,
  MARKET_CLOSED,
  MARKET_LOAD_FAILED,
  type MarketItem,
} from "@nuno/market";
import type { PresetTwinKey, TwinHair, TwinMakeup } from "@nuno/twin";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  isDefaultItem,
  loadMarket,
  marketItemName,
  removeFromCart,
  type MarketState,
} from "../../src/composition/market";
import { loadCurrentTwin } from "../../src/composition/twin";
import { useAppToast } from "../../src/ui/app-toast";
import { useMarketPurchase } from "../../src/ui/market-sheets";
import { OverlayFooter, OverlayHeader } from "../../src/ui/overlay-screen";
import { Spinner } from "../../src/ui/spinner";
import { TwinStyleThumb } from "../../src/ui/twin-style-thumb";
import { Text } from "../../src/ui/text";

const INK = "#151314";
const SUB = "#5F5C56";
const CARD = "#F6F5F3";
const LINE = "#EDECEA";
const CHERRY = "#B8233F";

type Load =
  | { kind: "loading" }
  | { kind: "ready"; market: MarketState }
  | { kind: "closed" }
  | { kind: "failed" };

/** 장바구니. 고른 줄만 사거나 지운다. 처음 열면 모든 줄이 골라져 있다 */
export default function CartScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [twin, setTwin] = useState<PresetTwinKey | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const seen = useRef<Set<string>>(new Set());

  const reload = useCallback(() => {
    void loadMarket().then((market) => {
      if (market === "closed" || !market) {
        setLoad({ kind: market === "closed" ? "closed" : "failed" });
        return;
      }
      setLoad({ kind: "ready", market });
      // 새로 본 줄은 골라 두고, 사용자가 고르기를 푼 줄은 그대로 둔다.
      setSelected((current) => {
        const next = new Set<string>();
        for (const id of market.cart) {
          if (current.has(id) || !seen.current.has(id)) next.add(id);
        }
        seen.current = new Set(market.cart);
        return next;
      });
    });
  }, []);
  useFocusEffect(reload);
  useEffect(() => {
    void loadCurrentTwin().then(setTwin);
  }, []);

  const purchase = useMarketPurchase(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/twin-market"));
  const market = load.kind === "ready" ? load.market : null;
  const items = market?.items ?? [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const lines = (market?.cart ?? [])
    .map((id) => byId.get(id))
    .filter((item): item is MarketItem => item !== undefined);
  const picked = lines.filter((item) => selected.has(item.id)).map((item) => item.id);
  const sum = cartTotal(picked, items);
  const allOn = lines.length > 0 && picked.length === lines.length;

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(lines.map((item) => item.id)));

  const remove = async (ids: readonly string[]) => {
    if (ids.length === 0) return;
    await removeFromCart(ids);
    toast.show(CART_REMOVED);
    reload();
  };

  const empty = market !== null && lines.length === 0;
  return (
    <View style={styles.screen}>
      <OverlayHeader title={CART_TITLE} onBack={back} />
      <ScrollView contentContainerStyle={styles.body}>
        {load.kind === "loading" ? (
          <Spinner aria-label="장바구니를 불러오는 중" color={INK} />
        ) : null}
        {load.kind === "closed" ? (
          <View style={styles.center}>
            <Text style={styles.sub}>{MARKET_CLOSED}</Text>
            <Pressable role="button" onPress={back} style={styles.ghost}>
              <Text style={styles.ghostLabel}>돌아가기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "failed" ? (
          <View style={styles.center}>
            <Text style={styles.sub}>{MARKET_LOAD_FAILED}</Text>
            <Pressable role="button" onPress={reload} style={styles.ghost}>
              <Text style={styles.ghostLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {empty ? (
          <View style={styles.center}>
            <Text role="heading" aria-level={2} style={styles.emptyTitle}>
              {CART_EMPTY_LINE}
            </Text>
            <Text style={styles.sub}>{CART_EMPTY_BODY}</Text>
            <Pressable role="button" onPress={back} style={styles.ghost}>
              <Text style={styles.ghostLabel}>{CART_GO_MARKET}</Text>
            </Pressable>
          </View>
        ) : null}
        {market && lines.length > 0 ? (
          <>
            <View style={styles.toolbar}>
              <Pressable
                role="checkbox"
                aria-checked={allOn}
                onPress={toggleAll}
                style={styles.checkRow}
              >
                <View style={[styles.box, allOn && styles.boxOn]}>
                  {allOn ? <Text style={styles.tick}>✓</Text> : null}
                </View>
                <Text style={styles.toolbarLabel}>{CART_SELECT_ALL}</Text>
              </Pressable>
              <Text style={styles.toolbarSub}>{cartSelectedLabel(picked.length)}</Text>
              <Pressable
                role="button"
                disabled={picked.length === 0}
                onPress={() => void remove(picked)}
                style={styles.textButton}
              >
                <Text style={[styles.toolbarLabel, picked.length === 0 && styles.off]}>
                  {CART_DELETE_SELECTED}
                </Text>
              </Pressable>
            </View>
            {lines.map((item) => {
              const name = marketItemName(item);
              const on = selected.has(item.id);
              return (
                <View key={item.id} style={styles.row}>
                  <Pressable
                    role="checkbox"
                    aria-checked={on}
                    aria-label={name}
                    onPress={() => toggle(item.id)}
                    style={styles.checkRow}
                  >
                    <View style={[styles.box, on && styles.boxOn]}>
                      {on ? <Text style={styles.tick}>✓</Text> : null}
                    </View>
                    {twin ? (
                      <TwinStyleThumb
                        twinKey={twin}
                        hair={
                          item.kind === "hair" && !isDefaultItem(item, twin)
                            ? (item.code as TwinHair)
                            : undefined
                        }
                        makeup={item.kind === "makeup" ? (item.code as TwinMakeup) : undefined}
                        size={THUMB}
                        zoom={item.kind === "hair" ? "head" : "face"}
                      />
                    ) : null}
                    <View style={styles.rowText}>
                      <Text style={styles.rowName}>{name}</Text>
                      <Text style={styles.rowKind}>
                        {item.kind === "hair" ? "헤어" : "메이크업"}
                      </Text>
                    </View>
                  </Pressable>
                  <Text style={styles.rowPrice}>{`${item.priceGold}골드`}</Text>
                  <Pressable
                    role="button"
                    aria-label={`${name} 삭제`}
                    onPress={() => void remove([item.id])}
                    style={styles.textButton}
                  >
                    <Text style={styles.deleteLabel}>삭제</Text>
                  </Pressable>
                </View>
              );
            })}
            <Text style={styles.note}>{CART_NOTE}</Text>
          </>
        ) : null}
      </ScrollView>
      {market && lines.length > 0 ? (
        <OverlayFooter>
          <Pressable
            role="button"
            disabled={sum.count === 0}
            aria-disabled={sum.count === 0}
            onPress={() => purchase.start(picked, sum.total)}
            style={[styles.buy, sum.count === 0 && styles.buyOff]}
          >
            <Text style={[styles.buyLabel, sum.count === 0 && styles.buyLabelOff]}>
              {cartBuyLabel(sum.count, sum.total)}
            </Text>
          </Pressable>
        </OverlayFooter>
      ) : null}
      {purchase.sheets}
    </View>
  );
}

const THUMB = 48;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  body: { paddingHorizontal: 16, paddingBottom: 24 },
  center: { alignItems: "center", gap: 12, marginTop: 64 },
  emptyTitle: { fontSize: 17, fontWeight: "700", color: INK },
  sub: { textAlign: "center", fontSize: 14, color: SUB },
  ghost: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 12,
    justifyContent: "center",
    backgroundColor: CARD,
  },
  ghostLabel: { fontSize: 15, fontWeight: "700", color: INK },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  checkRow: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#C9C7C3",
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { borderColor: INK, backgroundColor: INK },
  tick: { fontSize: 13, fontWeight: "700", color: "#fff" },
  toolbarLabel: { fontSize: 14, fontWeight: "600", color: INK },
  toolbarSub: { fontSize: 13, color: SUB },
  off: { color: "#B5B2AD" },
  textButton: { minHeight: 36, paddingHorizontal: 6, justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { fontSize: 15, fontWeight: "600", color: INK },
  rowKind: { fontSize: 12, color: SUB },
  rowPrice: { fontSize: 14, fontWeight: "700", color: INK },
  deleteLabel: { fontSize: 13, color: SUB },
  note: { marginTop: 16, fontSize: 13, color: SUB },
  buy: {
    height: 52,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  buyOff: { backgroundColor: CARD },
  buyLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
  buyLabelOff: { color: SUB },
});
