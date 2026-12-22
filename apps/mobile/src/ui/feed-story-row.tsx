import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { FeedStory } from "../composition/feed";
import { COLOR } from "./theme";
import { TwinFace } from "./twin-face";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/**
 * 홈 피드 얼굴 줄. 맨 앞 「내 룩북」 은 대표 트윈 얼굴에 「+」 를 붙인 원이고, 누르면 「게시물 올리기」 와
 * 「룩북 만들기」 메뉴가 열린다. 뒤로 팔로우한 사람마다 가장 최근 게시물 사진 원과 이름이 최근 순으로 이어진다.
 */
export function FeedStoryRow({
  twinKey,
  hair,
  stories,
  onMine,
  onOpen,
}: {
  twinKey: PresetTwinKey | null;
  hair?: TwinParams["hair"];
  stories: readonly FeedStory[];
  onMine: () => void;
  onOpen: (story: FeedStory) => void;
}) {
  return (
    <ScrollView
      testID="feed-story-row"
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      <Pressable role="button" aria-label="내 룩북" onPress={onMine} style={styles.item}>
        <View style={[styles.ring, styles.ringMine]}>
          {twinKey ? <TwinFace twinKey={twinKey} hair={hair} size={RING - 8} /> : null}
          <View style={styles.plus}>
            <Text style={styles.plusGlyph}>+</Text>
          </View>
        </View>
        <Text style={styles.name} numberOfLines={1}>
          내 룩북
        </Text>
      </Pressable>
      {stories.map((story) => (
        <Pressable
          key={story.postId}
          role="button"
          aria-label={`${story.author.name}의 최근 게시물 보기`}
          onPress={() => onOpen(story)}
          style={styles.item}
        >
          <View style={styles.ring}>
            <ServerPhoto uri={story.imageUrl} resizeMode="cover" style={styles.photo} />
          </View>
          <Text style={styles.name} numberOfLines={1}>
            {story.author.name}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const RING = 64;

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  item: { width: RING + 4, alignItems: "center", gap: 6 },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 2,
    borderColor: COLOR.line,
    alignItems: "center",
    justifyContent: "center",
  },
  ringMine: { borderColor: COLOR.line },
  photo: { width: RING - 8, height: RING - 8, borderRadius: (RING - 8) / 2, backgroundColor: COLOR.stage },
  plus: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.ink,
  },
  plusGlyph: { color: "#fff", fontSize: 14, fontWeight: "700", lineHeight: 16 },
  name: { fontSize: 12, color: COLOR.ink },
});
