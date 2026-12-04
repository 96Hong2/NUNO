import { PRESET_TWINS, presetTwin, type PresetTwinKey } from "@nuno/twin";
import { Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useToastOverSheet } from "./app-toast";
import { withRo } from "./korean-particle";
import { CloseIcon } from "./line-icon";
import { twinAssetsFor } from "./twin-assets";
import { useTwinHairs } from "./use-twin-hairs";

const INK = "#151314";
const SUB = "#5F5C56";
const ACCENT = "#B8233F";
const LINE = "#E7E6E3";

interface MyTwinSheetProps {
  visible: boolean;
  /** 무대 트윈. 「코디 중」 이다 */
  current: PresetTwinKey;
  /** 대표 트윈. ★ 를 붙인다 */
  representative: PresetTwinKey;
  onPick: (key: PresetTwinKey) => void;
  onEdit: () => void;
  onClose: () => void;
}

/**
 * 「코디」 칸 트윈 얼굴이 여는 「내 트윈」 시트. 프리셋 여섯 얼굴과 「트윈 꾸미기」 줄이 있다.
 * 대표 트윈 얼굴에 ★ 배지를 붙이고, 무대 트윈은 「코디 중」 이다. 룩에서 다른 트윈 무대를 열면 둘이 다르다.
 */
export function MyTwinSheet({
  visible,
  current,
  representative,
  onPick,
  onEdit,
  onClose,
}: MyTwinSheetProps) {
  const twinHairs = useTwinHairs();
  useToastOverSheet(visible);
  const currentName = presetTwin(current).name;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable role="button" style={styles.backdrop} onPress={onClose} aria-label="닫기" />
      <View role="dialog" aria-label="내 트윈" style={styles.sheet}>
        <View style={styles.grip} />
        <View style={styles.head}>
          <Text role="heading" aria-level={3} style={styles.title}>
            내 트윈
          </Text>
          <Text style={styles.repNote}>★ 대표 트윈</Text>
          <View style={styles.spacer} />
          <Pressable role="button" aria-label="닫기" hitSlop={12} onPress={onClose}>
            <CloseIcon color={INK} />
          </Pressable>
        </View>
        <View role="group" aria-label="트윈 목록" style={styles.grid}>
          {PRESET_TWINS.map((twin) => {
            const on = twin.key === current;
            const rep = twin.key === representative;
            return (
              <Pressable
                key={twin.key}
                role="button"
                aria-label={
                  on ? `${twin.name}, 지금 코디 중인 트윈` : `${withRo(twin.name)} 바꾸기`
                }
                onPress={() => onPick(twin.key)}
                style={styles.item}
              >
                <View style={[styles.ring, on && styles.ringOn]}>
                  <View style={styles.face}>
                    <Image
                      source={twinAssetsFor(twin.key, twinHairs[twin.key]).base}
                      style={styles.faceImage}
                    />
                  </View>
                  {rep ? (
                    <View style={styles.star}>
                      <Text style={styles.starGlyph}>★</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.name}>{twin.name}</Text>
                <Text style={[styles.sub, on && styles.subOn]}>{on ? "코디 중" : "바꾸기"}</Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable role="button" aria-label="트윈 꾸미기" onPress={onEdit} style={styles.editRow}>
          <View style={styles.editIcon}>
            <PencilIcon />
          </View>
          <View style={styles.editText}>
            <Text style={styles.editTitle}>트윈 꾸미기</Text>
            <Text style={styles.editSub}>{currentName}의 얼굴과 헤어, 체형을 바꿔요</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** 「트윈 꾸미기」 줄의 연필. 몸통 막대와 끝 점 */
function PencilIcon() {
  return (
    <View style={pencil.box} aria-hidden>
      <View style={pencil.body} />
      <View style={pencil.tip} />
    </View>
  );
}

const pencil = StyleSheet.create({
  box: { width: 20, height: 20 },
  body: {
    position: "absolute",
    left: 3,
    top: 7.5,
    width: 16,
    height: 5,
    borderWidth: 1.6,
    borderColor: INK,
    borderRadius: 1,
    transform: [{ rotate: "-45deg" }],
  },
  tip: {
    position: "absolute",
    left: 2,
    top: 15,
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: INK,
  },
});

const FACE = 64;
const RING = FACE + 8;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(21,19,20,0.4)" },
  sheet: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: "#fff",
  },
  grip: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 3,
    backgroundColor: "rgba(21,19,20,0.2)",
  },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 18, fontWeight: "700", color: INK },
  repNote: { fontSize: 13, color: SUB },
  spacer: { flex: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 16 },
  item: { width: "33.33%", alignItems: "center", gap: 2 },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
    marginBottom: 4,
  },
  ringOn: { borderColor: ACCENT },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    overflow: "hidden",
    backgroundColor: "#F2F1EF",
  },
  // 기본 사진의 얼굴이 원 가운데 오도록 크게 키워 위쪽을 보인다(「트윈 바꾸기」 시트와 같은 비율).
  faceImage: {
    width: FACE * 3.2,
    height: FACE * 4.3,
    marginLeft: -FACE * 1.1,
    marginTop: -FACE * 0.25,
  },
  star: {
    position: "absolute",
    right: -2,
    bottom: 0,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: LINE,
  },
  starGlyph: { fontSize: 12, lineHeight: 14, color: INK },
  name: { fontSize: 15, fontWeight: "700", color: INK },
  sub: { fontSize: 12, color: SUB },
  subOn: { color: ACCENT, fontWeight: "600" },
  editRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: LINE,
  },
  editIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F6F5F3",
  },
  editText: { flex: 1, gap: 2 },
  editTitle: { fontSize: 16, fontWeight: "700", color: INK },
  editSub: { fontSize: 13, color: SUB },
  chevron: { fontSize: 22, color: "#B5B2AC" },
});
