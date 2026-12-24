import type { SuggestScope } from "@nuno/outfit";
import { categoryLabel } from "@nuno/wardrobe";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { CatalogItem } from "./coordi-catalog";
import { CloseIcon, UndoIcon } from "./line-icon";
import { pressedState } from "./pressed-state";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const PAPER = "#FCFBFA";
const BAND = "#F6F5F3";
const LINE = "#E7E6E3";

interface SuggestPanelProps {
  /** 칸을 열거나 「다시 추천」 을 누른 순간 고정한 목록. 입히고 벗겨도 바뀌지 않는다 */
  picks: readonly CatalogItem[];
  /** 「코디 추천」 시트에서 고른 범위. 부제가 이것으로 갈린다 */
  scope: SuggestScope;
  isWorn: (item: CatalogItem) => boolean;
  onWear: (item: CatalogItem) => void;
  onDetail: (item: CatalogItem) => void;
  onRetry: () => void;
  onClose: () => void;
}

/**
 * 「코디 추천」 시트에서 범위를 고르면 열리는 「지금 코디에 어울리는 옷」.
 * 「입혀 보기」 를 누르면 입고 「입는 중」 이 되며, 다시 누르면 벗는다. 내 옷 그림을 누르면 옷 상세를 연다.
 * 위아래 선이 화면 폭 끝까지 가도록 옷 목록 좌우 여백 밖으로 낸다.
 */
export function SuggestPanel(props: SuggestPanelProps) {
  const { picks, scope } = props;
  return (
    <View role="region" aria-label="지금 코디에 어울리는 옷" style={styles.panel}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <Text style={styles.title}>지금 코디에 어울리는 옷</Text>
          <Text style={styles.sub}>
            {scope === "mine" ? "내 옷에서 골랐어요" : "전체 옷장에서 골랐어요"}
          </Text>
        </View>
        <Pressable role="button" onPress={props.onRetry} style={styles.retry}>
          <View aria-hidden style={styles.retryIcon}>
            <View style={styles.retryIconScale}>
              <UndoIcon color={INK} />
            </View>
          </View>
          <Text style={styles.retryLabel}>다시 추천</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-label="추천 닫기"
          onPress={props.onClose}
          style={styles.close}
        >
          <CloseIcon color={SUB} />
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {picks.map((item) => {
          const worn = props.isWorn(item);
          const photo = <Image source={item.thumb} resizeMode="contain" style={styles.fill} />;
          return (
            <View key={item.key} style={styles.pick}>
              {item.ref.kind === "garment" ? (
                <Pressable
                  role="button"
                  aria-label={`${item.name} 상세`}
                  onPress={() => props.onDetail(item)}
                  style={styles.photo}
                >
                  {photo}
                </Pressable>
              ) : (
                <View style={styles.photo}>{photo}</View>
              )}
              <Text style={styles.kind}>{categoryLabel(item.category)}</Text>
              <Text style={styles.name} numberOfLines={1}>
                {item.name}
              </Text>
              <Pressable
                role="button"
                aria-label={`${item.name} 입혀 보기`}
                {...pressedState(worn)}
                onPress={() => props.onWear(item)}
                style={[styles.wear, worn && styles.wearOn]}
              >
                <Text style={[styles.wearLabel, worn && styles.wearLabelOn]}>
                  {worn ? "입는 중" : "입혀 보기"}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

// 와이어프레임 v31 추천 칸 수치: 칸 padding 14/16, 머리 제목과 부제 사이 2, 옷 줄 padding 12 16 0, 열 96.
const styles = StyleSheet.create({
  flex: { flex: 1 },
  fill: { width: "100%", height: "100%" },
  panel: {
    marginTop: 8,
    marginBottom: 8,
    marginHorizontal: -16,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: LINE,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: "700", color: INK },
  sub: { marginTop: 2, fontSize: 12, lineHeight: 16, color: SUB },
  retry: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: BAND,
  },
  retryIcon: { width: 14, height: 14, alignItems: "center", justifyContent: "center" },
  retryIconScale: { transform: [{ scale: 14 / 24 }] },
  retryLabel: { fontSize: 13, fontWeight: "700", color: INK },
  close: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  row: { gap: 10, paddingTop: 12, paddingHorizontal: 16 },
  pick: { width: 96 },
  photo: { width: 96, height: 96, padding: "9%", borderRadius: 12, backgroundColor: BAND },
  kind: { marginTop: 6, fontSize: 12, lineHeight: 16, color: SUB },
  name: { fontSize: 12, lineHeight: 16, fontWeight: "600", color: INK },
  wear: {
    height: 32,
    marginTop: 2,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: BAND,
  },
  wearOn: { backgroundColor: INK },
  wearLabel: { fontSize: 12, fontWeight: "700", color: INK },
  wearLabelOn: { color: PAPER },
});
