import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import type { BookLook } from "../composition/lookbook";
import { BookLookImage } from "./book-look-image";
import { PlusMark } from "./fitting-plus-menu";
import { COLOR, RADIUS, SPACE, TEXT } from "./theme";

/** 표지 사진: 「모든 룩」 은 룩 그림, 서버 룩북은 서명 주소 사진 */
export type CoverPicture = { look: BookLook } | { url: string };

/** 책장 카드에 보이는 태그 수 상한 */
const CARD_TAGS_MAX = 2;

/**
 * 책장의 룩북 카드 한 장. 표지(3:4, 앞 룩 사진 한 장), 이름, 「룩 n개」, 태그 최대 2개다.
 * 룩이 없으면 표지에 「아직 룩이 없어요」. 태그가 없는 카드도 아래 정보 높이를 같게 둔다.
 */
export function BookCover({
  title,
  count,
  picture,
  tags = [],
  footer,
  onPress,
}: {
  title: string;
  count: number;
  picture: CoverPicture | null;
  /** # 없이 저장한 태그. 화면에서 # 를 붙인다 */
  tags?: readonly string[];
  /** 카드 아래 덧붙이는 줄(공개 범위 알약). 카드 누르기와 따로 눌린다 */
  footer?: ReactNode;
  onPress: () => void;
}) {
  const card = (
    <Pressable
      role="button"
      aria-label={`${title} 룩북 보기, 룩 ${count}개`}
      onPress={onPress}
      style={footer ? null : styles.book}
    >
      <View style={styles.cover}>
        {picture === null ? (
          <View style={styles.emptyCover}>
            <Text style={styles.emptyText}>아직 룩이 없어요</Text>
          </View>
        ) : "look" in picture ? (
          <BookLookImage look={picture.look} />
        ) : (
          <Image source={{ uri: picture.url }} resizeMode="cover" style={styles.fill} />
        )}
      </View>
      {/* 알약 줄이 붙고 태그가 없으면 빈 태그 자리를 두지 않고 알약을 룩 수 바로 아래에 둔다 */}
      <View style={footer && tags.length === 0 ? styles.infoShort : styles.info}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.count}>룩 {count}개</Text>
        {tags.length > 0 ? (
          <View style={styles.tags}>
            {tags.slice(0, CARD_TAGS_MAX).map((tag) => (
              <View key={tag} style={styles.tag}>
                <Text style={styles.tagLabel} numberOfLines={1}>
                  #{tag}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
  if (!footer) return card;
  return (
    <View style={styles.book}>
      {card}
      {footer}
    </View>
  );
}

/** 책장 끝 「새 룩북」 카드. 연한 면에 + 아이콘과 「새 룩북」 */
export function NewBookCard({ onPress }: { onPress: () => void }) {
  return (
    <Pressable role="button" aria-label="새 룩북" onPress={onPress} style={styles.book}>
      <View style={[styles.cover, styles.newCover]}>
        <PlusMark color={COLOR.ink} size={44} stroke={1.75} />
        <Text style={styles.newTitle}>새 룩북</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  book: { width: "48.3%" },
  cover: {
    aspectRatio: 3 / 4,
    borderRadius: RADIUS.image,
    overflow: "hidden",
    backgroundColor: COLOR.stage,
  },
  fill: { width: "100%", height: "100%" },
  emptyCover: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
  },
  emptyText: { ...TEXT.caption, color: COLOR.sub },
  // 이름 22 + 룩 수 18 + 태그 36 으로 높이를 고정해 태그가 없는 카드도 같은 줄에서 끝난다
  info: { height: 84 },
  infoShort: { height: 48, marginBottom: SPACE.s4 },
  title: { marginTop: SPACE.s8, fontSize: 16, lineHeight: 22, fontWeight: "600", color: COLOR.ink },
  count: { marginTop: 2, ...TEXT.caption, color: COLOR.muted },
  tags: { flexDirection: "row", gap: 6, marginTop: SPACE.s8 },
  tag: {
    flexShrink: 1,
    height: 28,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: COLOR.neutral,
  },
  tagLabel: { fontSize: 13, fontWeight: "500", color: COLOR.sub },
  newCover: {
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.s4,
    backgroundColor: COLOR.neutral,
  },
  newTitle: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: COLOR.ink },
});
