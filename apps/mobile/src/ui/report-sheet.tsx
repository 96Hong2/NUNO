import {
  chooseReportReason,
  REPORT_REASONS,
  SEEN_URL_MAX,
  showsSeenUrl,
  type ReportDraft,
} from "@nuno/safety";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";
import { TextInput } from "./text-input";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E4E1DC";
const PLACEHOLDER = "#A8A49D";

/**
 * 「신고하기」 시트: 사유 여덟 가운데 하나를 고르고 「신고 보내기」 를 누른다.
 * 「앱 밖에서 봤어요」 를 고르면 「본 곳의 주소」 칸이 생긴다. 칸이 비어도 보낼 수 있다.
 */
export function ReportSheet({
  visible,
  draft,
  busy,
  onChange,
  onSend,
  onClose,
}: {
  visible: boolean;
  draft: ReportDraft;
  busy: boolean;
  onChange: (draft: ReportDraft) => void;
  onSend: () => void;
  onClose: () => void;
}) {
  return (
    <OverlaySheet visible={visible} title="신고하기" onClose={onClose} maxHeight="88%">
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.intro}>
          신고는 24시간 안에 사람이 확인해요. 신고한 사람이 누구인지는 상대에게 알리지 않아요
        </Text>
        <View role="radiogroup" aria-label="신고 사유" style={styles.list}>
          {REPORT_REASONS.map((option, index) => {
            const selected = draft.reason === option.reason;
            return (
              <Pressable
                key={option.reason}
                role="radio"
                aria-checked={selected}
                aria-label={option.label}
                onPress={() => onChange(chooseReportReason(draft, option.reason))}
                style={[styles.row, index > 0 && styles.divider]}
              >
                <View style={[styles.radio, selected && styles.radioOn]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.label}>{option.label}</Text>
                  {option.note ? <Text style={styles.note}>{option.note}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {showsSeenUrl(draft) ? (
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>본 곳의 주소</Text>
            <TextInput
              aria-label="본 곳의 주소"
              value={draft.seenUrl}
              onChangeText={(seenUrl) => onChange({ ...draft, seenUrl })}
              placeholder="본 곳의 주소를 입력해 주세요"
              placeholderTextColor={PLACEHOLDER}
              maxLength={SEEN_URL_MAX}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={styles.input}
            />
          </View>
        ) : null}
      </ScrollView>
      <Pressable
        role="button"
        disabled={busy}
        onPress={onSend}
        style={[styles.send, busy && styles.busy]}
      >
        <Text style={styles.sendLabel}>신고 보내기</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  intro: { fontSize: 14, lineHeight: 20, color: SUB },
  list: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE },
  // 한 줄 높이 52 이상: 왼쪽 원 20, 글자 두 줄까지
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: LINE },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: LINE,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: INK },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: INK },
  rowText: { flex: 1, gap: 2 },
  label: { fontSize: 15, lineHeight: 21, color: INK },
  note: { fontSize: 12, lineHeight: 16, color: SUB },
  field: { gap: 8 },
  fieldLabel: { fontSize: 14, fontWeight: "600", color: INK },
  input: {
    fontSize: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LINE,
    color: INK,
  },
  send: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: INK,
  },
  busy: { opacity: 0.6 },
  sendLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
