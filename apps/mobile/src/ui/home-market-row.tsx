import { MARKET_GO, MARKET_NEW_TITLE, type MarketItem } from "@nuno/market";
import type { PresetTwinKey, TwinHair, TwinMakeup, TwinParams } from "@nuno/twin";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { isDefaultItem, marketItemName } from "../composition/market";
import { COLOR } from "./theme";
import { TwinStyleThumb } from "./twin-style-thumb";
import { Text } from "./text";

const COLUMNS = 4;
const GAP = 8;

/**
 * 2차 출시 홈 「추천」 의 「트윈 마켓 새 상품」 줄. 제목과 「마켓 가기 ›」, 상품 넷을 한 줄 네 칸으로 둔다.
 * 그림은 대표 트윈에 그 상품을 얹은 모습이고, 상품을 누르면 그 종류 칩이 켜진 트윈 마켓을 연다.
 */
export function HomeMarketRow({
  items,
  twinKey,
  hair,
  width,
}: {
  items: readonly MarketItem[];
  twinKey: PresetTwinKey;
  hair?: TwinParams["hair"];
  /** 줄이 차지하는 폭 */
  width: number;
}) {
  const router = useRouter();
  const cell = Math.max(0, Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS));
  return (
    <View testID="home-market-row" style={styles.row}>
      <View style={styles.head}>
        <Text role="heading" aria-level={3} style={styles.title}>
          {MARKET_NEW_TITLE}
        </Text>
        <Pressable
          role="button"
          aria-label="마켓 가기"
          hitSlop={6}
          onPress={() => router.push("/twin-market")}
          style={styles.go}
        >
          <Text style={styles.goLabel}>{MARKET_GO}</Text>
        </Pressable>
      </View>
      <View style={styles.grid}>
        {items.map((item) => {
          const name = marketItemName(item);
          const itemHair =
            item.kind === "hair"
              ? isDefaultItem(item, twinKey)
                ? undefined
                : (item.code as TwinHair)
              : hair;
          return (
            <Pressable
              key={item.id}
              role="button"
              aria-label={`${name} 마켓에서 보기`}
              onPress={() => router.push({ pathname: "/twin-market", params: { kind: item.kind } })}
              style={{ width: cell, gap: 4 }}
            >
              <TwinStyleThumb
                twinKey={twinKey}
                hair={itemHair}
                makeup={item.kind === "makeup" ? (item.code as TwinMakeup) : undefined}
                size={cell}
                zoom={item.kind === "hair" ? "head" : "face"}
                radius={10}
              />
              <Text numberOfLines={1} style={styles.name}>
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { paddingTop: 4 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  go: { height: 32, justifyContent: "center" },
  goLabel: { fontSize: 13, color: COLOR.sub },
  grid: { flexDirection: "row", columnGap: GAP, marginTop: 8 },
  name: { fontSize: 11, fontWeight: "600", color: COLOR.ink },
});
