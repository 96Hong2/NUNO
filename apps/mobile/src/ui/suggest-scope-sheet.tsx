import type { SuggestScope } from "@nuno/outfit";
import { Pressable, StyleSheet, View } from "react-native";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";

const SCOPES: { scope: SuggestScope; label: string; sub: string }[] = [
  { scope: "mine", label: "내 옷으로만 추천", sub: "옷장 「내 옷」 칸에서만 골라요" },
  { scope: "all", label: "전체 옷장 추천", sub: "내 옷, 기본 제공 옷에서 골라요" },
];

interface SuggestScopeSheetProps {
  visible: boolean;
  onPick: (scope: SuggestScope) => void;
  onClose: () => void;
}

/** 코디 무대 「코디 추천」 이 여는 시트. 고른 범위로 「지금 코디에 어울리는 옷」 을 연다 */
export function SuggestScopeSheet({ visible, onPick, onClose }: SuggestScopeSheetProps) {
  return (
    <OverlaySheet visible={visible} title="어떤 옷으로 추천할까요?" onClose={onClose}>
      <View>
        {SCOPES.map((item) => (
          <Pressable
            key={item.scope}
            role="button"
            aria-label={item.label}
            onPress={() => onPick(item.scope)}
            style={styles.row}
          >
            <Text style={styles.label}>{item.label}</Text>
            <Text style={styles.sub}>{item.sub}</Text>
          </Pressable>
        ))}
      </View>
    </OverlaySheet>
  );
}

// 줄 꼴은 「코디 메뉴」 시트의 항목 줄(높이 52, 글자 15, 부제 12)과 같다.
const styles = StyleSheet.create({
  row: { minHeight: 52, justifyContent: "center", gap: 2, paddingVertical: 8 },
  label: { fontSize: 15, color: "#151314" },
  sub: { fontSize: 12, color: "#5F5C56" },
});
