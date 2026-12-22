import { PRESET_TWINS, twinHeightText, type PresetTwinKey } from "@nuno/twin";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { useToastOverSheet } from "./app-toast";
import { COLOR } from "./theme";
import { TwinFace } from "./twin-face";
import { Text } from "./text";

interface TwinSwitchSheetProps {
  visible: boolean;
  current: PresetTwinKey;
  onPick: (key: PresetTwinKey) => void;
  onClose: () => void;
  /** 시트 제목. 기본은 홈의 「트윈 바꾸기」 다 */
  title?: string;
  /** 트윈별 키. 값이 있는 트윈만 이름 아래에 「162cm」 처럼 보인다(2차 출시 홈) */
  heights?: Partial<Record<PresetTwinKey, number>>;
}

/** 홈 「트윈 바꾸기」 시트. 프리셋 여섯을 둥근 얼굴로 보이고 지금 트윈에 테두리를 붙인다. */
export function TwinSwitchSheet({
  visible,
  current,
  onPick,
  onClose,
  title = "트윈 바꾸기",
  heights,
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
            const height = heights?.[twin.key];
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
                {height !== undefined ? <Text style={styles.height}>{twinHeightText(height)}</Text> : null}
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
  // 이름과 키 사이는 아이템 간격 6 에서 4 를 덜어 2 만 띄운다.
  height: { marginTop: -4, fontSize: 13, color: COLOR.sub },
});
