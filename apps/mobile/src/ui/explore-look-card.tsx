import { TWIN_LOOK_BADGE } from "@nuno/feed";
import { Pressable, StyleSheet, View } from "react-native";
import type { ExploreLook } from "../composition/explore";
import { InitialAvatar } from "./initial-avatar";
import { COLOR } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/**
 * 「추천」 의 트윈 룩 카드: 사진(3:4), 왼쪽 위 「트윈 룩」 배지, 제목, 이름 첫 글자 원과 이름.
 * 사진을 누르면 그 룩만 보는 화면, 이름을 누르면 주인 프로필이다.
 */
export function ExploreLookCard({
  look,
  width,
  onOpen,
  onAuthor,
}: {
  look: ExploreLook;
  width: number;
  onOpen: () => void;
  onAuthor: () => void;
}) {
  return (
    <View testID="explore-look-card" style={{ width }}>
      <Pressable role="button" aria-label={`${look.title} 트윈 룩 보기`} onPress={onOpen} style={styles.photo}>
        <ServerPhoto uri={look.imageUrl} resizeMode="cover" style={styles.fill} />
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeLabel}>{TWIN_LOOK_BADGE}</Text>
        </View>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>
        {look.title}
      </Text>
      <Pressable role="button" aria-label={`${look.name} 프로필 보기`} onPress={onAuthor} style={styles.author}>
        <InitialAvatar name={look.name} size={22} />
        <Text style={styles.authorName} numberOfLines={1}>
          {look.name}
        </Text>
      </Pressable>
    </View>
  );
}

/** 탐색 카드 사진 아래 글자 칸 높이(제목 28, 작성자 줄 30). 두 열 쌓기 높이 계산에 쓴다 */
export const EXPLORE_CARD_TEXT = 58;

const styles = StyleSheet.create({
  photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: 12, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%" },
  badge: {
    position: "absolute",
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  badgeLabel: { fontSize: 11, fontWeight: "700", color: COLOR.ink },
  title: { marginTop: 8, minHeight: 20, lineHeight: 20, fontSize: 14, fontWeight: "600", color: COLOR.ink },
  author: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  authorName: { flexShrink: 1, fontSize: 13, fontWeight: "600", color: COLOR.ink },
});
