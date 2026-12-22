import { useMemo, useRef, useState } from "react";
import {
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { FIXED_BOX_FONT_SCALE } from "./font-scale";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const ACCENT = "#B8233F";

/** 손잡이 지름. 막대 양 끝에서 손잡이 반만큼 안쪽이 끝값 자리다 */
const THUMB = 24;
/** 값 풍선 너비. 「기본」 두 글자가 들어간다 */
const BUBBLE = 40;
/** 손잡이 가운데에서 이 거리 안을 누르면 손잡이를 잡은 것으로 본다. 손가락 폭(44)의 반이다 */
const GRAB = 22;

interface ValueSliderProps {
  /** 막대 이름. 화면 읽기 도구와 e2e 가 이 이름으로 막대를 찾는다 */
  label: string;
  value: number;
  min: number;
  max: number;
  /** 막대 왼쪽, 오른쪽 끝 글자(예: 「갸름하게」, 「넓게」). 없으면 막대만 그린다 */
  lowLabel?: string;
  highLabel?: string;
  /** 미는 동안 값이 바뀔 때마다 부른다. 한 칸은 1 이다 */
  onChange: (value: number) => void;
  /**
   * 한 번 밀 때 값이 처음 바뀌기 직전에 한 번 부른다. 값이 그대로면 부르지 않는다.
   * 「되돌리기」 가 민 앞 값을 기억할 때 쓴다.
   */
  onSlideStart?: () => void;
}

/** 웹 키보드 키마다 미는 양. big 은 막대 폭의 1/20 칸이다 */
const KEY_STEPS: Record<string, number | "big" | "-big" | "min" | "max"> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
  PageUp: "big",
  PageDown: "-big",
  Home: "min",
  End: "max",
};

/** 손잡이 위 값 글자. 가운데 0 이 있는 막대는 0 을 「기본」, 양수를 「+3」 꼴로 보인다 */
function bubbleLabel(value: number, centered: boolean): string {
  if (!centered) return String(value);
  if (value === 0) return "기본";
  return value > 0 ? `+${value}` : String(value);
}

/**
 * 가운데 0 표시가 있는 막대. 손잡이 위에 지금 값을 보인다.
 * 손잡이를 끌면 움직인 만큼, 막대의 다른 자리를 누르면 그 자리로 값이 바뀐다. 웹에서는 키보드로도 민다.
 */
export function ValueSlider({
  label,
  value,
  min,
  max,
  lowLabel,
  highLabel,
  onChange,
  onSlideStart,
}: ValueSliderProps) {
  const [trackWidth, setTrackWidth] = useState(0);
  const latest = useRef({ trackWidth, value, min, max, onChange, onSlideStart });
  latest.current = { trackWidth, value, min, max, onChange, onSlideStart };
  const startX = useRef(0);
  // 이번 손대기에서 아직 값이 바뀌지 않았으면 true. 처음 바뀔 때 onSlideStart 를 부르고 false 로 둔다.
  const untouched = useRef(false);

  const responder = useMemo(() => {
    const usableWidth = () => Math.max(1, latest.current.trackWidth - THUMB);
    const valueAt = (x: number) => {
      const { min: low, max: high } = latest.current;
      const ratio = Math.min(1, Math.max(0, (x - THUMB / 2) / usableWidth()));
      return Math.round(low + ratio * (high - low));
    };
    const thumbCenter = () => {
      const { value: now, min: low, max: high } = latest.current;
      const ratio = high > low ? (now - low) / (high - low) : 0;
      return THUMB / 2 + ratio * usableWidth();
    };
    const set = (x: number) => {
      const next = valueAt(x);
      if (next === latest.current.value) return;
      if (untouched.current) {
        untouched.current = false;
        latest.current.onSlideStart?.();
      }
      latest.current.onChange(next);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event: GestureResponderEvent) => {
        untouched.current = true;
        const x = event.nativeEvent.locationX;
        const thumbX = thumbCenter();
        // 손잡이를 잡으면 값은 그대로 두고 손가락이 움직인 만큼만 민다. -100~100 막대는 한 칸이 1~2px 라,
        // 누른 자리로 값을 다시 잡으면 손잡이를 잡기만 해도 값이 몇 칸 튄다. 막대의 다른 자리를 누르면 그 자리로 옮긴다.
        if (Math.abs(x - thumbX) <= GRAB) {
          startX.current = thumbX;
          return;
        }
        startX.current = x;
        set(x);
      },
      onPanResponderMove: (_event, gesture) => set(startX.current + gesture.dx),
    });
  }, []);

  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, value + delta));
    if (next === value) return;
    onSlideStart?.();
    onChange(next);
  };

  const bigStep = Math.max(1, Math.round((max - min) / 20));
  const ratio = max > min ? (value - min) / (max - min) : 0;
  const thumbLeft = ratio * Math.max(0, trackWidth - THUMB);
  const zeroRatio = max > min ? (0 - min) / (max - min) : 0;
  const showZero = min < 0 && max > 0;
  const zeroLeft = THUMB / 2 + zeroRatio * Math.max(0, trackWidth - THUMB);
  const fillLeft = showZero ? Math.min(zeroLeft, thumbLeft + THUMB / 2) : THUMB / 2;
  const fillRight = showZero ? Math.max(zeroLeft, thumbLeft + THUMB / 2) : thumbLeft + THUMB / 2;

  const onLayout = (event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width);

  return (
    <View style={styles.row}>
      {lowLabel ? <Text style={styles.end}>{lowLabel}</Text> : null}
      <View
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        // 화면 읽기 프로그램의 위아래 쓸기는 큰 칸으로 민다. -100~100 막대를 한 칸씩 밀면 너무 길다.
        onAccessibilityAction={(event) =>
          step(event.nativeEvent.actionName === "increment" ? bigStep : -bigStep)
        }
        focusable
        // 웹 키보드: 화살표는 한 칸, Page Up/Down 은 큰 칸, Home/End 는 양 끝으로 민다.
        // react-native-web 이 onKeyDown 을 넘긴다.
        {...({
          onKeyDown: (event: { key: string; preventDefault: () => void }) => {
            const delta = KEY_STEPS[event.key];
            if (delta === undefined) return;
            event.preventDefault();
            if (delta === "min") step(min - value);
            else if (delta === "max") step(max - value);
            else step(delta === "big" ? bigStep : delta === "-big" ? -bigStep : delta);
          },
        } as object)}
        onLayout={onLayout}
        style={styles.track}
        {...responder.panHandlers}
      >
        <View pointerEvents="none" style={styles.rail}>
          <View
            style={[styles.fill, { left: fillLeft - THUMB / 2, width: fillRight - fillLeft }]}
          />
        </View>
        {showZero ? (
          <View pointerEvents="none" style={[styles.zero, { left: zeroLeft - 1 }]} />
        ) : null}
        <View
          pointerEvents="none"
          style={[styles.bubble, { left: thumbLeft + THUMB / 2 - BUBBLE / 2 }]}
        >
          <Text maxFontSizeMultiplier={FIXED_BOX_FONT_SCALE} style={styles.bubbleText}>
            {bubbleLabel(value, showZero)}
          </Text>
        </View>
        <View pointerEvents="none" style={[styles.thumb, { left: thumbLeft }]} />
      </View>
      {highLabel ? <Text style={styles.end}>{highLabel}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  end: { fontSize: 12, fontWeight: "600", color: SUB },
  // 손잡이 위 값 풍선까지 담는 높이 58. 막대는 아래쪽 40 자리에 있다.
  track: { flex: 1, minWidth: 0, height: 58, justifyContent: "flex-end", cursor: "pointer" },
  rail: {
    position: "absolute",
    left: THUMB / 2,
    right: THUMB / 2,
    top: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: LINE,
  },
  fill: { position: "absolute", top: 0, bottom: 0, borderRadius: 2, backgroundColor: ACCENT },
  zero: {
    position: "absolute",
    top: 36,
    width: 2,
    height: 12,
    borderRadius: 1,
    backgroundColor: SUB,
  },
  bubble: {
    position: "absolute",
    top: 0,
    width: BUBBLE,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  bubbleText: { fontSize: 12, fontWeight: "700", color: "#fff" },
  thumb: {
    position: "absolute",
    top: 30,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: INK,
  },
});
