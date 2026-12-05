import {
  FEATURED_STAGE_EMPTY,
  FEATURED_STAGE_GUIDE,
  featuredCountLabel,
  lookTitleFromNames,
} from "@nuno/lookbook";
import { useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { FeaturedLook } from "../composition/lookbook";
import { CHERRY } from "./garment-card";
import { COLOR, RADIUS, SPACE, TEXT } from "./theme";

/** 대표 룩 제목. 입은 옷 이름으로 만든다 */
export const featuredTitle = (look: FeaturedLook) =>
  lookTitleFromNames(
    look.wornItems
      .map((item) => item.name)
      .filter((name): name is string => typeof name === "string"),
  );

/**
 * 피팅룸 「룩북」 칸 맨 위 대표 룩 무대. 고른 순서대로 옆으로 넘기고 아래 점 표시가 따라온다.
 * 대표 룩이 없으면 점선 칸에 「아직 대표 룩이 없어요」 와 검은 「대표 룩 고르기」 다.
 */
export function FeaturedLookStage({
  looks,
  max,
  onPick,
  onWorn,
  onAll,
}: {
  looks: readonly FeaturedLook[];
  max: number;
  onPick: () => void;
  onWorn: (look: FeaturedLook) => void;
  onAll: () => void;
}) {
  const width = useWindowDimensions().width - SPACE.gutter * 2;
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.max(looks.length - 1, 0));
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    if (next !== page) setPage(next);
  };

  return (
    <View testID="featured-stage" style={styles.stage}>
      <View style={styles.head}>
        <Text style={styles.count}>{featuredCountLabel(looks.length, max)}</Text>
        {looks.length > 0 ? (
          <Pressable role="button" onPress={onPick} style={styles.pickLink}>
            <Text style={styles.pickLinkLabel}>대표 룩 고르기</Text>
          </Pressable>
        ) : null}
      </View>
      {looks.length === 0 ? (
        <View style={[styles.empty, { width }]}>
          <Text style={styles.emptyTitle}>{FEATURED_STAGE_EMPTY}</Text>
          <Text style={styles.guide}>{FEATURED_STAGE_GUIDE}</Text>
          <Pressable role="button" onPress={onPick} style={styles.emptyButton}>
            <Text style={styles.emptyButtonLabel}>대표 룩 고르기</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            aria-label="대표 룩"
            style={{ width }}
          >
            {looks.map((look) => {
              const title = featuredTitle(look);
              return (
                <View key={look.resultId} style={[styles.photo, { width }]}>
                  <Image source={{ uri: look.imageUrl }} resizeMode="contain" style={styles.fill} />
                  <View style={styles.aiBadge}>
                    <Text style={styles.aiLabel}>AI 생성</Text>
                  </View>
                  <Text style={styles.lookTitle} numberOfLines={1}>
                    {title}
                  </Text>
                  <Pressable
                    role="button"
                    aria-label={`${title}, 입은 옷 ${look.wornItems.length}벌 보기`}
                    onPress={() => onWorn(look)}
                    style={styles.wornPill}
                  >
                    <Text style={styles.wornLabel}>입은 옷 {look.wornItems.length}</Text>
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>
          <View style={styles.dots} aria-label={`${current + 1}번째 대표 룩`}>
            {looks.map((look, index) => (
              <View
                key={look.resultId}
                testID={index === current ? "featured-dot-on" : undefined}
                style={[styles.dot, index === current && styles.dotOn]}
              />
            ))}
          </View>
          <Text style={styles.guide}>{FEATURED_STAGE_GUIDE}</Text>
        </>
      )}
      <Pressable role="button" onPress={onAll} style={styles.allLink}>
        <Text style={styles.allLinkLabel}>내 룩북 전체 보기 {">"}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { paddingHorizontal: SPACE.gutter, gap: SPACE.s8, paddingBottom: SPACE.s16 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  count: { ...TEXT.section, color: COLOR.ink },
  pickLink: { paddingVertical: 6, paddingLeft: 8 },
  pickLinkLabel: { fontSize: 14, fontWeight: "600", color: COLOR.sub },
  photo: {
    aspectRatio: 4 / 5,
    borderRadius: RADIUS.image,
    overflow: "hidden",
    backgroundColor: COLOR.stage,
  },
  fill: { width: "100%", height: "100%" },
  aiBadge: {
    position: "absolute",
    top: 10,
    left: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  aiLabel: { color: "#fff", fontSize: 11, fontWeight: "700" },
  lookTitle: {
    position: "absolute",
    left: 12,
    right: 110,
    bottom: 14,
    fontSize: 15,
    fontWeight: "700",
    color: "#fff",
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowRadius: 4,
  },
  wornPill: {
    position: "absolute",
    right: 10,
    bottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: "#fff",
  },
  wornLabel: { fontSize: 13, fontWeight: "700", color: COLOR.ink },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, paddingTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#D6D2CD" },
  dotOn: { width: 18, backgroundColor: CHERRY },
  guide: { ...TEXT.caption, color: COLOR.sub, textAlign: "center" },
  empty: {
    alignItems: "center",
    gap: SPACE.s8,
    paddingVertical: SPACE.s32,
    borderRadius: RADIUS.image,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#C9C6C1",
  },
  emptyTitle: { fontSize: 16, fontWeight: "700", color: COLOR.ink },
  emptyButton: {
    marginTop: SPACE.s8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: COLOR.ink,
  },
  emptyButtonLabel: { color: "#fff", fontSize: 14, fontWeight: "700" },
  allLink: { alignSelf: "flex-end", paddingVertical: 4 },
  allLinkLabel: { fontSize: 14, fontWeight: "600", color: COLOR.ink },
});
