import { PRESET_TWINS, type PresetTwinKey } from "@nuno/twin";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useToastOverSheet } from "./app-toast";
import { TwinFace } from "./twin-face";

interface TwinSwitchSheetProps {
  visible: boolean;
  current: PresetTwinKey;
  onPick: (key: PresetTwinKey) => void;
  onClose: () => void;
  /** 시트 제목. 기본은 홈의 「트윈 바꾸기」 다 */
  title?: string;
}

/** 홈 「트윈 바꾸기」 시트. 프리셋 여섯을 둥근 얼굴로 보이고 지금 트윈에 테두리를 붙인다. */
export function TwinSwitchSheet({
  visible,
  current,
  onPick,
  onClose,
  title = "트윈 바꾸기",
}: TwinSwitchSheetProps) {
  useToastOverSheet(visible);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable role="button" style={styles.backdrop} onPress={onClose} aria-label="닫기" />
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Text role="heading" aria-level={3} style={styles.title}>
            {title}
          </Text>
          <Pressable role="button" aria-label="닫기" hitSlop={12} onPress={onClose}>
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>
        <View role="radiogroup" aria-label="트윈" style={styles.grid}>
          {PRESET_TWINS.map((twin) => {
            const on = twin.key === current;
            return (
              <Pressable
                key={twin.key}
                role="radio"
                aria-checked={on}
                aria-label={twin.name}
                onPress={() => onPick(twin.key)}
                style={styles.item}
              >
                <View style={[styles.face, on && styles.faceOn]}>
                  <TwinFace twinKey={twin.key} size={FACE - 4} />
                </View>
                <Text style={styles.name}>{twin.name}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const FACE = 64;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    padding: 24,
    gap: 16,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    backgroundColor: "#fff",
  },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { fontSize: 18, fontWeight: "600" },
  close: { fontSize: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 16 },
  item: { width: "33.33%", alignItems: "center", gap: 6 },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: "#f2f2f2",
  },
  faceOn: { borderColor: "#111" },
  name: { fontSize: 13 },
});
