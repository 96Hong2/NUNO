import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./text";

const INK = "#151314";
const CARD = "#F4F3F1";
/** 「옷 추가」 줄 바탕. 와이어프레임 v31 의 주 버튼 색이다 */
const PRIMARY = INK;
/** + 배지 바탕(강조색) */
export const PLUS_BADGE_COLOR = "#B8233F";

interface FittingPlusMenuProps {
  visible: boolean;
  /** 메뉴 카드 아랫변을 화면 아래에서 띄울 거리 */
  bottom: number;
  onClose: () => void;
  onAddGarment: () => void;
  onNewLookbook: () => void;
}

/**
 * 하단 피팅룸 얼굴 원의 + 배지가 여는 「피팅룸 + 메뉴」. 탭 막대 위에 떠 있는 카드다.
 * 1차 출시에는 트윈이 하나라 「새 트윈」 을 두지 않는다. 「트윈 마켓」, 「스토어에서 찾기」 도 없다.
 */
export function FittingPlusMenu({
  visible,
  bottom,
  onClose,
  onAddGarment,
  onNewLookbook,
}: FittingPlusMenuProps) {
  if (!visible) return null;
  return (
    <View style={styles.layer} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Pressable role="button" aria-label="닫기" style={styles.backdrop} onPress={onClose} />
      <View role="dialog" aria-label="피팅룸 + 메뉴" style={[styles.card, { bottom }]}>
        <Pressable role="button" aria-label="옷 추가" onPress={onAddGarment} style={styles.add}>
          <PlusMark color="#fff" size={24} />
          <View style={styles.addText}>
            <Text style={styles.addTitle}>옷 추가</Text>
            <Text style={styles.addSub}>사진이나 상품 링크로 옷장에 추가해요</Text>
          </View>
        </Pressable>
        <View style={styles.grid}>
          <Pressable role="button" onPress={onNewLookbook} style={styles.more}>
            <BookMark />
            <Text style={styles.moreLabel}>룩북 만들기</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/** 선 두 개로 그린 + 표시 */
export function PlusMark({
  color,
  size,
  stroke = 2,
}: {
  color: string;
  size: number;
  stroke?: number;
}) {
  const arm = size * 0.5;
  return (
    <View aria-hidden style={{ width: size, height: size }}>
      <View
        style={{
          position: "absolute",
          left: (size - arm) / 2,
          top: (size - stroke) / 2,
          width: arm,
          height: stroke,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: (size - stroke) / 2,
          top: (size - arm) / 2,
          width: stroke,
          height: arm,
          borderRadius: stroke / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

/** 「룩북 만들기」 앞 20 아이콘: 세로로 선 책 */
function BookMark() {
  return (
    <View aria-hidden style={styles.bookIcon}>
      <View style={styles.bookSpine} />
    </View>
  );
}

// 자리와 크기는 와이어프레임 v31 「피팅룸 더하기 메뉴」 를 따른다.
const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 30 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(21,19,20,0.28)" },
  card: {
    position: "absolute",
    alignSelf: "center",
    width: 340,
    maxWidth: "94%",
    padding: 10,
    borderRadius: 20,
    backgroundColor: "#fff",
    boxShadow: "0px 8px 28px rgba(21,19,20,0.18)",
  },
  add: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: PRIMARY,
  },
  addText: { flex: 1, gap: 2 },
  addTitle: { fontSize: 17, fontWeight: "700", color: "#fff" },
  addSub: { fontSize: 13, color: "rgba(255,255,255,0.8)" },
  grid: { flexDirection: "row", gap: 8, marginTop: 8 },
  more: {
    width: "48.8%",
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: CARD,
  },
  moreLabel: { fontSize: 14, fontWeight: "600", color: INK },
  bookIcon: {
    width: 16,
    height: 18,
    marginHorizontal: 2,
    borderWidth: 1.75,
    borderRadius: 2,
    borderColor: INK,
  },
  bookSpine: {
    position: "absolute",
    left: 3,
    top: 0,
    bottom: 0,
    width: 1.75,
    backgroundColor: INK,
  },
});
