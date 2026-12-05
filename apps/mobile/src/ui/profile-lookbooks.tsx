import { lookTitleFromNames } from "@nuno/lookbook";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { PublicLook, PublicLookbook } from "../composition/social";
import { PhotoPager } from "./photo-pager";
import { COLOR, SPACE } from "./theme";

type View_ = "book" | "photo";

const titleOf = (look: PublicLook) => lookTitleFromNames(look.wornItems.map((item) => item.name));

/**
 * 남의 프로필 「룩북」 탭. 칩 「룩북 형태로 보기」(처음 켜짐), 「사진으로 보기」. 고른 보기는 화면 안에만 둔다.
 * 룩북마다 카드 하나이고 「1 / N」, 「앞 룩」, 「다음 룩」 으로 넘긴다. 사진이나 「입은 옷 N」 을 누르면 입은 옷 시트다.
 */
export function ProfileLookbooks({
  lookbooks,
  onWorn,
}: {
  lookbooks: readonly PublicLookbook[];
  onWorn: (look: PublicLook) => void;
}) {
  const [mode, setMode] = useState<View_>("book");
  if (lookbooks.length === 0) {
    return <Text style={styles.empty}>아직 공개한 룩북이 없어요</Text>;
  }
  return (
    <View style={styles.wrap}>
      <View role="radiogroup" aria-label="룩북 보기" style={styles.chips}>
        {(
          [
            ["book", "룩북 형태로 보기"],
            ["photo", "사진으로 보기"],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            role="radio"
            aria-checked={mode === key}
            onPress={() => setMode(key)}
            style={[styles.chip, mode === key && styles.chipOn]}
          >
            <Text style={[styles.chipLabel, mode === key && styles.chipLabelOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {lookbooks.map((book) => (
        <BookCard key={book.lookbookId} book={book} mode={mode} onWorn={onWorn} />
      ))}
    </View>
  );
}

function BookCard({
  book,
  mode,
  onWorn,
}: {
  book: PublicLookbook;
  mode: View_;
  onWorn: (look: PublicLook) => void;
}) {
  const screen = useWindowDimensions().width;
  const [index, setIndex] = useState(0);
  const current = Math.min(index, book.looks.length - 1);
  const outer = screen - SPACE.gutter * 2;
  const isBook = mode === "book";
  // 룩북 형태는 표지 틀 안쪽에 사진을 두고 뒤로 쪽 그림 둘을 겹친다.
  const width = isBook ? outer - 36 : outer;
  const height = Math.round((width * 4) / 3);
  const look = book.looks[current];

  const pager = (
    <PhotoPager
      count={book.looks.length}
      index={current}
      width={width}
      height={height}
      onIndex={setIndex}
      label={`${book.title} 룩북 사진`}
      prevLabel="앞 룩"
      nextLabel="다음 룩"
      renderPage={(page) => {
        const item = book.looks[page];
        if (!item) return null;
        return (
          <Pressable
            role="button"
            aria-label={`${titleOf(item)}, 입은 옷 보기`}
            onPress={() => onWorn(item)}
            style={styles.fill}
          >
            <Image source={{ uri: item.imageUrl }} resizeMode="cover" style={styles.fill} />
          </Pressable>
        );
      }}
      overlay={
        <>
          <View style={styles.aiBadge} pointerEvents="none">
            <Text style={styles.aiLabel}>AI 생성</Text>
          </View>
          {look ? (
            <Pressable
              role="button"
              aria-label={`입은 옷 ${look.wornItems.length}벌 보기`}
              onPress={() => onWorn(look)}
              style={[styles.wornPill, isBook ? styles.wornPillBook : styles.wornPillPhoto]}
            >
              <Text style={styles.wornLabel}>입은 옷 {look.wornItems.length}</Text>
            </Pressable>
          ) : null}
          {!isBook ? (
            <View style={styles.photoCaption} pointerEvents="none">
              <Text style={styles.photoTitle} numberOfLines={1}>
                {book.title}
              </Text>
              <Text style={styles.photoCount}>룩 {book.looks.length}</Text>
            </View>
          ) : null}
        </>
      }
    />
  );

  return (
    <View testID="profile-book-card" style={styles.card}>
      {isBook ? (
        <View style={styles.cover}>
          <View style={[styles.backPage, styles.backPageFar]} />
          <View style={[styles.backPage, styles.backPageNear]} />
          <View style={styles.coverFrame}>{pager}</View>
        </View>
      ) : (
        <View style={styles.photoFrame}>{pager}</View>
      )}
      {isBook ? (
        <View style={styles.caption}>
          <Text style={styles.bookTitle} numberOfLines={1}>
            {book.title}
          </Text>
          <Text style={styles.bookCount}>룩 {book.looks.length}</Text>
        </View>
      ) : null}
      {isBook && look ? (
        <Text style={styles.lookTitle} numberOfLines={1}>
          {titleOf(look)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: SPACE.gutter, gap: 20, paddingTop: 12 },
  empty: { paddingHorizontal: SPACE.gutter, paddingVertical: 32, fontSize: 14, color: COLOR.sub },
  chips: { flexDirection: "row", gap: 8 },
  chip: { paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: "center", backgroundColor: COLOR.neutral },
  chipOn: { backgroundColor: COLOR.ink },
  chipLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  chipLabelOn: { color: "#fff" },
  card: { gap: 8 },
  cover: { paddingRight: 12 },
  backPage: {
    position: "absolute",
    top: 8,
    bottom: 8,
    borderRadius: 14,
    backgroundColor: "#E7E3DF",
    borderWidth: 1,
    borderColor: COLOR.line,
  },
  backPageFar: { left: 12, right: 0 },
  backPageNear: { left: 6, right: 6 },
  coverFrame: {
    padding: 12,
    paddingLeft: 24,
    borderRadius: 16,
    backgroundColor: "#2A282A",
    overflow: "hidden",
  },
  photoFrame: { borderRadius: 16, overflow: "hidden", backgroundColor: COLOR.stage },
  fill: { width: "100%", height: "100%", backgroundColor: COLOR.stage },
  aiBadge: {
    position: "absolute",
    top: 12,
    left: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  aiLabel: { color: "#fff", fontSize: 11, fontWeight: "700" },
  wornPill: {
    position: "absolute",
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 17,
    justifyContent: "center",
    backgroundColor: "#fff",
  },
  wornPillBook: { left: 12, bottom: 12 },
  wornPillPhoto: { right: 12, bottom: 12 },
  wornLabel: { fontSize: 13, fontWeight: "700", color: COLOR.ink },
  photoCaption: { position: "absolute", left: 14, bottom: 14, right: 120 },
  photoTitle: { color: "#fff", fontSize: 16, fontWeight: "700" },
  photoCount: { color: "#fff", fontSize: 13 },
  caption: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  bookTitle: { fontSize: 16, fontWeight: "700", color: COLOR.ink, flexShrink: 1 },
  bookCount: { fontSize: 13, color: COLOR.sub },
  lookTitle: { fontSize: 14, color: COLOR.sub },
});
