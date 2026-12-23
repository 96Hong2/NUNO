import { CREATORS_TITLE } from "@nuno/feed";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { ExploreCreator } from "../composition/explore";
import { COLOR } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/** 아직 읽는 중일 때 그려 둘 빈 원의 수. 390 폭 화면을 채운다 */
const EMPTY_SPOTS = [0, 1, 2, 3, 4];

/**
 * 「이번 주 주목받는 유저」: 최근 게시물 사진 원(56)과 이름을 옆으로 민다. 누르면 그 사람 프로필이다.
 * creators 가 null 이면 아직 읽는 중이다. 같은 높이의 빈 원을 두어, 도착할 때 아래 탭 줄이 밀리지 않게 한다.
 */
export function ExploreCreatorsRow({
  creators,
  onOpen,
}: {
  creators: ExploreCreator[] | null;
  onOpen: (userId: string) => void;
}) {
  if (creators?.length === 0) return null;
  return (
    <View style={styles.wrap}>
      <Text role="heading" aria-level={2} style={styles.title}>
        {CREATORS_TITLE}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {(creators ? [] : EMPTY_SPOTS).map((spot) => (
          <View key={spot} style={styles.item}>
            <View style={styles.photo} />
            <Text style={styles.name}> </Text>
          </View>
        ))}
        {(creators ?? []).map((creator) => (
          <Pressable
            key={creator.userId}
            role="button"
            aria-label={`${creator.name} 프로필 보기`}
            onPress={() => onOpen(creator.userId)}
            style={styles.item}
          >
            <ServerPhoto uri={creator.imageUrl} resizeMode="cover" style={styles.photo} />
            <Text style={styles.name} numberOfLines={1}>
              {creator.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: 16 },
  title: { paddingHorizontal: 16, fontSize: 16, fontWeight: "700", color: COLOR.ink },
  row: { gap: 16, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  item: { width: 56, alignItems: "center", gap: 6 },
  photo: { width: 56, height: 56, borderRadius: 28, backgroundColor: COLOR.stage },
  name: { maxWidth: 64, fontSize: 12, fontWeight: "500", color: COLOR.ink },
});
