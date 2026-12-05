import { refKey, type Outfit } from "@nuno/outfit";
import { Image, StyleSheet, View } from "react-native";
import { lookPhotoOf, type CatalogItem } from "./coordi-catalog";
import { COLOR } from "./theme";

/**
 * 「입혀 본 코디」 칸 그림. 그 트윈이 그 코디를 입은 착장 사진이 있으면 사진을, 없으면 코디의 옷 그림을 넷까지 두 줄로 그린다.
 * 코디 옷 시트의 「최근 입혀 본 코디」 카드와 같은 규칙이다. 부모 칸을 꽉 채운다.
 */
export function RecentOutfitPicture({
  twinKey,
  outfit,
  catalog,
}: {
  twinKey: string;
  outfit: Outfit;
  catalog: ReadonlyMap<string, CatalogItem>;
}) {
  const photo = lookPhotoOf(twinKey, outfit);
  if (photo) return <Image source={photo} resizeMode="cover" style={styles.fill} />;
  const items = outfit
    .map((piece) => catalog.get(refKey(piece.ref)))
    .filter((item): item is CatalogItem => Boolean(item))
    .slice(0, 4);
  return (
    <View style={styles.thumbs}>
      {items.map((item) => (
        <Image key={item.key} source={item.thumb} resizeMode="contain" style={styles.thumb} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: "100%", height: "100%" },
  thumbs: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    justifyContent: "center",
    gap: 4,
    padding: 8,
    backgroundColor: COLOR.neutral,
  },
  thumb: { width: "44%", aspectRatio: 3 / 4 },
});
