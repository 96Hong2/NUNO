import { stepPage } from "@nuno/social";
import { useEffect, useRef, type ReactNode } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from "react-native";
import { Text } from "./text";

/**
 * 옆으로 밀거나 좌우 화살표로 넘기는 사진 칸. 끝에서 다음은 처음, 처음에서 앞은 끝으로 돈다.
 * 오른쪽 위 「n / N」 쪽 번호를 그린다. 사진이 한 장이면 화살표를 두지 않는다.
 */
export function PhotoPager({
  count,
  index,
  width,
  height,
  onIndex,
  renderPage,
  prevLabel,
  nextLabel,
  label,
  overlay,
  pageBadge = true,
}: {
  count: number;
  index: number;
  width: number;
  height: number;
  onIndex: (index: number) => void;
  renderPage: (index: number) => ReactNode;
  prevLabel: string;
  nextLabel: string;
  /** 사진 칸 접근 이름 */
  label: string;
  /** 사진 위에 얹을 것(입은 옷 단추, 점 표시 등) */
  overlay?: ReactNode;
  /** 오른쪽 위 「n / N」. 한 장만 보는 화면은 끈다 */
  pageBadge?: boolean;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const shown = useRef(index);

  useEffect(() => {
    if (shown.current === index) return;
    shown.current = index;
    scroll.current?.scrollTo({ x: index * width, animated: false });
  }, [index, width]);

  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    if (next !== shown.current && next >= 0 && next < count) {
      shown.current = next;
      onIndex(next);
    }
  };
  const step = (direction: 1 | -1) => onIndex(stepPage(index, count, direction));

  return (
    <View style={{ width, height }}>
      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        scrollEventThrottle={16}
        aria-label={label}
        style={{ width, height }}
      >
        {Array.from({ length: count }, (_, page) => (
          <View key={page} style={{ width, height }}>
            {renderPage(page)}
          </View>
        ))}
      </ScrollView>
      {overlay}
      {pageBadge ? (
        <View style={styles.pageBadge} pointerEvents="none">
          <Text style={styles.pageLabel}>
            {index + 1} / {count}
          </Text>
        </View>
      ) : null}
      {count > 1 ? (
        <>
          <Pressable
            role="button"
            aria-label={prevLabel}
            onPress={() => step(-1)}
            style={[styles.arrow, styles.arrowLeft, { top: height / 2 - 20 }]}
          >
            <Text style={styles.arrowGlyph}>‹</Text>
          </Pressable>
          <Pressable
            role="button"
            aria-label={nextLabel}
            onPress={() => step(1)}
            style={[styles.arrow, styles.arrowRight, { top: height / 2 - 20 }]}
          >
            <Text style={styles.arrowGlyph}>›</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pageBadge: {
    position: "absolute",
    top: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: "rgba(21,19,20,0.6)",
  },
  pageLabel: { color: "#fff", fontSize: 13, fontWeight: "700" },
  arrow: {
    position: "absolute",
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.9)",
  },
  arrowLeft: { left: 8 },
  arrowRight: { right: 8 },
  arrowGlyph: { fontSize: 24, lineHeight: 26, color: "#151314", fontWeight: "600" },
});
