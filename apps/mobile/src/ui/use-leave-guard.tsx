import { usePreventRemove } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import { OverlaySheet } from "./overlay-sheet";
import { Text } from "./text";
import { COLOR } from "./theme";

interface LeaveGuardOptions {
  /** 저장하지 않은 것이 있다. 이때만 나가기 전에 묻는다 */
  dirty: boolean;
  /** 시트 본문. 나가면 무엇이 사라지는지 적는다 */
  body: string;
  /** 시트를 닫고 화면에 남는 단추 이름 */
  stay: string;
}

interface LeaveGuard {
  /** 묻지 않고 나간다. 저장한 뒤나 「취소」 처럼 버리기로 정한 단추가 쓴다 */
  leaveNow: (go: () => void) => void;
  /** 화면 맨 끝에 두는 「저장하지 않고 나갈까요?」 시트 */
  sheet: ReactNode;
}

/**
 * 고친 것을 저장하지 않고 화면을 나가려 하면 먼저 묻는다.
 * 머리 줄 「뒤로」 와 화면 왼쪽 끝 밀기가 모두 이 시트를 연다.
 */
export function useLeaveGuard({ dirty, body, stay }: LeaveGuardOptions): LeaveGuard {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const allowLeave = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    pending.current = repeat;
    Keyboard.dismiss();
    setOpen(true);
  });
  const leaveNow = (go: () => void) => {
    pending.current = null;
    setOpen(false);
    setLeaving(true);
    allowLeave();
    go();
  };
  const sheet = (
    <OverlaySheet visible={open} title="저장하지 않고 나갈까요?" onClose={() => setOpen(false)}>
      <Text style={styles.body}>{body}</Text>
      <View style={styles.buttons}>
        <Pressable
          role="button"
          onPress={() => pending.current && leaveNow(pending.current)}
          style={[styles.button, styles.leave]}
        >
          <Text style={styles.leaveLabel}>나가기</Text>
        </Pressable>
        <Pressable
          role="button"
          onPress={() => setOpen(false)}
          style={[styles.button, styles.stay]}
        >
          <Text style={styles.stayLabel}>{stay}</Text>
        </Pressable>
      </View>
    </OverlaySheet>
  );
  return { leaveNow, sheet };
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, color: "#5F5C56" },
  buttons: { flexDirection: "row", gap: 8 },
  button: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  leave: { backgroundColor: "#F6F5F3" },
  leaveLabel: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  stay: { backgroundColor: COLOR.ink },
  stayLabel: { fontSize: 15, fontWeight: "700", color: "#fff" },
});
