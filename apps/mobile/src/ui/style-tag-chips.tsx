import { STYLE_TAGS } from "@nuno/profile";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";

/** 스타일 해시태그 18개를 고르는 칩 묶음. 온보딩 2단계와 마이 「내 해시태그」 시트가 함께 쓴다. */
export function StyleTagChips({
  selected,
  onToggle,
}: {
  selected: readonly string[];
  onToggle: (tag: string) => void;
}) {
  return (
    <View role="group" aria-label="스타일 해시태그" style={styles.chips}>
      {STYLE_TAGS.map((tag) => {
        const on = selected.includes(tag);
        return (
          <Pressable
            key={tag}
            role="checkbox"
            aria-checked={on}
            aria-label={`#${tag}`}
            onPress={() => onToggle(tag)}
            style={StyleSheet.flatten([styles.chip, on && styles.chipOn])}
          >
            <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>#{tag}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#d0d0d0",
  },
  chipOn: { backgroundColor: "#111", borderColor: "#111" },
  chipLabel: { fontSize: 14, color: "#333" },
  chipLabelOn: { color: "#fff" },
});
