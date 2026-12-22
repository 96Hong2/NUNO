import type { ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { SimilarItem } from "../composition/wardrobe";
import { OverlaySheet } from "./overlay-sheet";
import { SAMPLE_GARMENT_IMAGES } from "./sample-assets";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const CARD = "#F2F1EF";

interface SimilarGarmentsSheetProps {
  visible: boolean;
  /** 위쪽 고른 옷 카드 */
  garment: { name: string; thumbUri: string; closetLabel: string };
  /** null 이면 아직 읽는 중이다 */
  items: readonly SimilarItem[] | null;
  /** 「코디에 담기」. 없으면(담은 옷 칸 옷) 버튼을 두지 않는다 */
  onWear?: () => void;
  onOpenGarment: (id: string) => void;
  onClose: () => void;
}

const closetLabel = (item: SimilarItem) =>
  item.kind === "sample" ? "기본 제공 옷" : item.closet === "mine" ? "내 옷" : "담은 옷";

/** 옷 상세 「유사 상품 비교」 가 여는 시트. 고른 옷 카드, 「유사 상품」 묶음, 아래 「코디에 담기」 순서다 */
export function SimilarGarmentsSheet(props: SimilarGarmentsSheetProps) {
  const { visible, garment, items, onWear, onOpenGarment, onClose } = props;
  return (
    <OverlaySheet visible={visible} title="유사 상품" onClose={onClose} maxHeight="88%">
      <View style={styles.picked}>
        <View style={styles.pickedThumb}>
          <Image source={{ uri: garment.thumbUri }} resizeMode="contain" style={styles.fill} />
        </View>
        <View style={styles.pickedText}>
          <Text style={styles.pickedName} numberOfLines={2}>
            {garment.name}
          </Text>
          <Text style={styles.sub}>{garment.closetLabel}</Text>
        </View>
      </View>
      <Text style={styles.groupLabel}>유사 상품</Text>
      <ScrollView style={styles.list}>
        {items === null ? null : items.length === 0 ? (
          <Text style={styles.empty}>비슷한 옷이 아직 없어요</Text>
        ) : (
          <View style={styles.grid}>
            {items.map((item) => (
              <View key={item.id} style={styles.cell}>
                <CardFrame
                  label={item.name}
                  onPress={item.kind === "closet" ? () => onOpenGarment(item.id) : undefined}
                >
                  <View style={styles.photo}>
                    <Image
                      source={
                        item.kind === "closet"
                          ? { uri: item.thumbUri }
                          : SAMPLE_GARMENT_IMAGES[item.sampleKey]
                      }
                      resizeMode="contain"
                      style={styles.photoImage}
                    />
                  </View>
                  <Text style={styles.name} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={styles.sub}>{closetLabel(item)}</Text>
                </CardFrame>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      {onWear ? (
        <Pressable role="button" onPress={onWear} style={styles.wear}>
          <Text style={styles.wearLabel}>코디에 담기</Text>
        </Pressable>
      ) : null}
    </OverlaySheet>
  );
}

/** 옷장 옷 카드는 눌러 그 옷 상세를 열고, 기본 제공 옷 카드는 보기만 한다 */
function CardFrame({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress?: () => void;
  children: ReactNode;
}) {
  if (!onPress) return <View aria-label={label}>{children}</View>;
  return (
    <Pressable role="button" aria-label={label} onPress={onPress}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  picked: { flexDirection: "row", alignItems: "center", gap: 12 },
  pickedThumb: { width: 64, height: 64, padding: 5, borderRadius: 10, backgroundColor: CARD },
  fill: { width: "100%", height: "100%" },
  pickedText: { flex: 1, minWidth: 0, gap: 2 },
  pickedName: { fontSize: 14, lineHeight: 19, fontWeight: "600", color: INK },
  groupLabel: { fontSize: 12, color: SUB },
  list: { flexGrow: 0 },
  empty: { paddingVertical: 24, fontSize: 14, color: SUB, textAlign: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -4, rowGap: 10 },
  cell: { width: "33.333%", paddingHorizontal: 4 },
  photo: {
    aspectRatio: 3 / 4,
    borderRadius: 10,
    backgroundColor: CARD,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  photoImage: { width: "76%", height: "76%" },
  name: { marginTop: 4, fontSize: 12, lineHeight: 16, fontWeight: "600", color: INK },
  sub: { fontSize: 12, color: SUB },
  wear: {
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: INK,
  },
  wearLabel: { fontSize: 15, fontWeight: "700", color: "#fff" },
});
