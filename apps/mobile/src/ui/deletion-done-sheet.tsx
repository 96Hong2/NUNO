import { useEffect, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import {
  deleteDeviceRecords,
  deletionFinishedOnDevice,
  keepDeviceRecords,
} from "../composition/account";
import { useAppToast } from "./app-toast";
import { OverlaySheet } from "./overlay-sheet";
import { useProfile } from "./profile-gate";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const DANGER = "#B42318";

/**
 * 「계정 삭제가 끝났어요」 시트. 앱을 열 때 기기의 신청 기록 기한이 지났으면 한 번 뜬다.
 * 「그대로 두기」 가 기본이고, 바깥을 눌러 닫아도 같다. 「이 휴대폰에서도 삭제」 는 확인 시트를 거친다.
 * 기기 기록을 지운 뒤에는 프로필을 다시 읽어 온보딩 첫 화면으로 간다.
 */
export function DeletionDoneSheet() {
  const { refresh } = useProfile();
  const toast = useAppToast();
  const [step, setStep] = useState<"done" | "confirm" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void deletionFinishedOnDevice().then((finished) => {
      if (alive && finished) setStep("done");
    });
    return () => {
      alive = false;
    };
  }, []);

  const keep = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await keepDeviceRecords();
    } catch {
      // 토큰과 생성 요청은 신청 때 이미 지웠다. 기록이 남으면 다음에 열 때 다시 묻는다.
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteDeviceRecords();
    } catch {
      setBusy(false);
      toast.show("이 휴대폰의 기록을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setBusy(false);
    setStep(null);
    await refresh();
  };

  return (
    <>
      <OverlaySheet
        visible={step === "done"}
        title="계정 삭제가 끝났어요"
        onClose={() => void keep()}
      >
        <Text style={styles.body}>이 휴대폰에 옷장과 「내 코디」 가 남아 있어요</Text>
        <Pressable
          role="button"
          disabled={busy}
          onPress={() => void keep()}
          style={[styles.button, styles.inkFill, busy && styles.busy]}
        >
          <Text style={styles.inkLabel}>그대로 두기</Text>
        </Pressable>
        <Pressable
          role="button"
          disabled={busy}
          onPress={() => setStep("confirm")}
          style={[styles.button, styles.outline, busy && styles.busy]}
        >
          <Text style={styles.dangerLabel}>이 휴대폰에서도 삭제</Text>
        </Pressable>
      </OverlaySheet>
      <OverlaySheet
        visible={step === "confirm"}
        title="이 휴대폰의 옷장과 「내 코디」 를 삭제할까요?"
        titleLines={2}
        hideClose
        onClose={() => setStep("done")}
      >
        <Pressable
          role="button"
          disabled={busy}
          onPress={() => void remove()}
          style={[styles.button, styles.dangerFill, busy && styles.busy]}
        >
          <Text style={styles.inkLabel}>삭제</Text>
        </Pressable>
        <Pressable
          role="button"
          disabled={busy}
          onPress={() => setStep("done")}
          style={[styles.button, styles.outline, busy && styles.busy]}
        >
          <Text style={styles.outlineLabel}>취소</Text>
        </Pressable>
      </OverlaySheet>
    </>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, color: SUB },
  button: { alignItems: "center", justifyContent: "center", height: 52, borderRadius: 12 },
  inkFill: { backgroundColor: INK },
  dangerFill: { backgroundColor: DANGER },
  outline: { borderWidth: 1, borderColor: LINE, backgroundColor: "#fff" },
  busy: { opacity: 0.6 },
  inkLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  outlineLabel: { color: INK, fontSize: 16, fontWeight: "600" },
  dangerLabel: { color: DANGER, fontSize: 16, fontWeight: "600" },
});
