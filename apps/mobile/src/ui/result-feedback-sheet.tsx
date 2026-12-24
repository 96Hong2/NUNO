import {
  RESULT_FEEDBACK_NOTE_LABEL,
  RESULT_FEEDBACK_NOTE_MAX,
  RESULT_FEEDBACK_NOTE_PLACEHOLDER,
  RESULT_FEEDBACK_REASONS,
  RESULT_FEEDBACK_SEND,
  RESULT_FEEDBACK_TITLE,
  resultFeedbackNoteCount,
  type ResultFeedbackChoice,
} from "@nuno/generation";
import { Pressable, StyleSheet, View } from "react-native";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";
import { TextInput } from "./text-input";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const RADIO_OFF = "#CFCCD3";
const PLACEHOLDER = "#A9A6A0";

/**
 * 「어떤 점이 이상한가요?」 시트: 사유 넷 가운데 하나를 고르고 「보내기」 를 누른다.
 * 사유를 고르기 전에는 「보내기」 가 눌리지 않는다. 「기타」 를 고르면 글 칸이 나온다(글은 적지 않아도 된다).
 */
export function ResultFeedbackSheet({
  visible,
  reason,
  note,
  busy,
  onChange,
  onNoteChange,
  onSend,
  onClose,
}: {
  visible: boolean;
  reason: ResultFeedbackChoice | null;
  /** 「기타」 글 칸의 글 */
  note: string;
  busy: boolean;
  onChange: (reason: ResultFeedbackChoice) => void;
  onNoteChange: (note: string) => void;
  onSend: () => void;
  onClose: () => void;
}) {
  const disabled = reason === null || busy;
  return (
    <OverlaySheet visible={visible} title={RESULT_FEEDBACK_TITLE} onClose={onClose}>
      <View role="radiogroup" aria-label="이상한 점" style={styles.list}>
        {RESULT_FEEDBACK_REASONS.map((option) => {
          const selected = reason === option.reason;
          return (
            <Pressable
              key={option.reason}
              role="radio"
              aria-checked={selected}
              aria-label={option.label}
              onPress={() => onChange(option.reason)}
              style={[styles.option, selected && styles.optionOn]}
            >
              <View style={[styles.radio, selected && styles.radioOn]} />
              <Text style={styles.label}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {reason === "other" ? (
        <View style={styles.noteField}>
          <TextInput
            aria-label={RESULT_FEEDBACK_NOTE_LABEL}
            value={note}
            onChangeText={onNoteChange}
            maxLength={RESULT_FEEDBACK_NOTE_MAX}
            multiline
            placeholder={RESULT_FEEDBACK_NOTE_PLACEHOLDER}
            placeholderTextColor={PLACEHOLDER}
            style={styles.noteInput}
          />
          <Text style={styles.noteCount}>{resultFeedbackNoteCount(note)}</Text>
        </View>
      ) : null}
      <Pressable
        role="button"
        disabled={disabled}
        aria-disabled={disabled}
        onPress={onSend}
        style={[styles.send, reason === null ? styles.sendOff : busy && styles.busy]}
      >
        <Text style={[styles.sendLabel, reason === null && styles.sendLabelOff]}>
          {RESULT_FEEDBACK_SEND}
        </Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8, marginTop: 4 },
  // 사유 한 칸: 높이 54 이상, 테두리 둥근 상자, 고르면 진한 테두리
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 54,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  optionOn: { borderColor: INK, boxShadow: `inset 0px 0px 0px 1px ${INK}` },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: RADIO_OFF },
  radioOn: { borderWidth: 7, borderColor: INK },
  label: { flex: 1, fontSize: 15, fontWeight: "600", color: INK },
  // 「기타」 글 칸: 사유 칸과 같은 테두리, 높이 96, 아래 오른쪽 글자 수
  noteField: {
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  noteInput: {
    minHeight: 72,
    fontSize: 15,
    lineHeight: 21,
    color: INK,
    textAlignVertical: "top",
  },
  noteCount: { alignSelf: "flex-end", marginTop: 4, fontSize: 12, color: SUB },
  send: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: INK,
  },
  sendOff: { backgroundColor: LINE },
  busy: { opacity: 0.6 },
  sendLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  sendLabelOff: { color: SUB },
});
