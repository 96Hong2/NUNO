import type { ReactElement } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";

export interface ItemChip {
  key: string;
  label: string;
}

/**
 * 막대 하나로 고칠 항목을 고르는 가로 칩 줄. 「트윈 꾸미기」 얼굴 탭과 체형 편집 「세부 조절」 이 쓴다.
 * 칩 줄의 접근 이름은 「조절 항목」 이고, 칩은 탭 역할이다. 칩 바탕색은 놓이는 카드에 맞춰 받는다.
 */
export function ItemChipRow({
  items,
  selected,
  onSelect,
  chipColor,
  style,
}: {
  items: readonly ItemChip[];
  selected: string;
  onSelect: (key: string, index: number) => void;
  chipColor: string;
  style?: StyleProp<ViewStyle>;
}): ReactElement {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View role="tablist" aria-label="조절 항목" style={[styles.row, style]}>
        {items.map((item, index) => {
          const on = item.key === selected;
          return (
            <Pressable
              key={item.key}
              role="tab"
              aria-selected={on}
              onPress={() => onSelect(item.key, index)}
              style={[styles.chip, { backgroundColor: on ? INK : chipColor }]}
            >
              <Text style={[styles.label, on && styles.labelOn]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6 },
  chip: { height: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: "center" },
  label: { fontSize: 13, fontWeight: "600", color: SUB },
  labelOn: { color: "#fff" },
});
