import { PRESET_TWINS, presetTwin, type PresetTwinKey } from "@nuno/twin";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { OverlaySheet } from "./overlay-sheet";
import { TwinFace } from "./twin-face";
import { Text } from "./text";

const INK = "#151314";
const ACCENT = "#B8233F";

interface WearTwinSheetProps {
  visible: boolean;
  /** 대표 트윈. 시트를 열 때 골라져 있다 */
  representative: PresetTwinKey;
  busy?: boolean;
  onWear: (twinKey: PresetTwinKey) => void;
  onClose: () => void;
}

/**
 * 룩의 「트윈에 입혀 보기」 가 여는 「입힐 트윈 선택」 시트. 트윈 여섯 얼굴(3열)과 「<이름>에게 입히기」 버튼.
 * 고른 트윈은 체리 링이고, 처음에는 대표 트윈이 골라져 있다. 고르기는 대표 트윈을 바꾸지 않는다.
 */
export function WearTwinSheet({
  visible,
  representative,
  busy = false,
  onWear,
  onClose,
}: WearTwinSheetProps) {
  const [picked, setPicked] = useState(representative);
  useEffect(() => {
    if (visible) setPicked(representative);
  }, [visible, representative]);

  return (
    <OverlaySheet visible={visible} title="입힐 트윈 선택" onClose={onClose}>
      <View role="radiogroup" aria-label="입힐 트윈" style={styles.grid}>
        {PRESET_TWINS.map((twin) => {
          const on = twin.key === picked;
          return (
            <Pressable
              key={twin.key}
              role="radio"
              aria-checked={on}
              aria-label={twin.key === representative ? `${twin.name}, 대표` : twin.name}
              onPress={() => setPicked(twin.key)}
              style={styles.item}
            >
              <View style={[styles.ring, on && styles.ringOn]}>
                <TwinFace twinKey={twin.key} size={FACE} />
              </View>
              <View style={styles.nameRow}>
                <Text style={[styles.name, on && styles.nameOn]}>{twin.name}</Text>
                {twin.key === representative ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>대표</Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        role="button"
        disabled={busy}
        onPress={() => onWear(picked)}
        style={[styles.primary, busy && styles.busy]}
      >
        <Text style={styles.primaryLabel}>{`${presetTwin(picked).name}에게 입히기`}</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const FACE = 64;
const RING = FACE + 8;

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 18, paddingVertical: 4 },
  item: { width: "33.33%", alignItems: "center", gap: 6 },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  ringOn: { borderColor: ACCENT },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  name: { fontSize: 14, fontWeight: "500", color: INK },
  nameOn: { fontWeight: "700" },
  badge: { paddingHorizontal: 6, height: 18, borderRadius: 9, justifyContent: "center", backgroundColor: INK },
  badgeText: { fontSize: 11, fontWeight: "700", color: "#fff" },
  primary: {
    height: 52,
    marginTop: 8,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: INK,
  },
  busy: { opacity: 0.6 },
  primaryLabel: { fontSize: 16, fontWeight: "700", color: "#fff" },
});
