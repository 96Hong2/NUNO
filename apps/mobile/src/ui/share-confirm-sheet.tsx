import { shareConfirmBody, type ShareExpiryDays } from "@nuno/share";
import { Pressable, StyleSheet, Text } from "react-native";
import { OverlaySheet } from "./overlay-sheet";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

/** 「링크를 만들까요?」. 「취소」 와 바깥은 시트만 닫는다 */
export function ShareConfirmSheet({
  visible,
  days,
  busy,
  onCreate,
  onClose,
}: {
  visible: boolean;
  days: ShareExpiryDays;
  busy: boolean;
  onCreate: () => void;
  onClose: () => void;
}) {
  return (
    <OverlaySheet visible={visible} title="링크를 만들까요?" hideClose onClose={onClose}>
      <Text style={styles.body}>{shareConfirmBody(days)}</Text>
      <Pressable
        role="button"
        disabled={busy}
        onPress={onCreate}
        style={[styles.button, styles.ink, busy && styles.busy]}
      >
        <Text style={styles.inkLabel}>만들고 복사하기</Text>
      </Pressable>
      <Pressable
        role="button"
        disabled={busy}
        onPress={onClose}
        style={[styles.button, styles.line, styles.pair]}
      >
        <Text style={styles.lineLabel}>취소</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, color: SUB },
  button: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  ink: { backgroundColor: INK },
  line: { borderWidth: 1, borderColor: LINE, backgroundColor: "#fff" },
  pair: { marginTop: -6 },
  busy: { opacity: 0.6 },
  inkLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  lineLabel: { color: INK, fontSize: 16, fontWeight: "600" },
});
