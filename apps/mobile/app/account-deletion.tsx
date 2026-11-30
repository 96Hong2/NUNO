import {
  DELETION_NOTE,
  deletionNoticeRows,
  deletionRequestNotice,
  type DeletionNoticeRow,
  type DeletionRequestOutcome,
} from "@nuno/safety";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  loadDeletionPreview,
  loadPhotoRetention,
  requestAccountDeletion,
} from "../src/composition/account";
import { legalInfo, openMail } from "../src/composition/legal";
import { useAppToast } from "../src/ui/app-toast";
import { ConfirmSheet } from "../src/ui/generate-sheets";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";
const DANGER = "#B42318";

// 「설정」 의 「계정 삭제」. 서버에서 삭제되는 자료만 줄로 적는다. 옷장과 「내 코디」 는 기기에 남아 줄이 없다.
// 「충전한 골드 N」 줄을 누르면 운영자 메일을 연다. 신청하면 로그아웃된 마이로 간다.
export default function AccountDeletionScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [rows, setRows] = useState<DeletionNoticeRow[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const operatorEmail = legalInfo().operatorEmail;

  useEffect(() => {
    let alive = true;
    void Promise.all([
      loadDeletionPreview().catch(() => null),
      loadPhotoRetention().catch(() => null),
    ]).then(([paidBalance, retentionDays]) => {
      if (alive) setRows(deletionNoticeRows(paidBalance, retentionDays));
    });
    return () => {
      alive = false;
    };
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

  const request = async () => {
    if (busy) return;
    setBusy(true);
    let outcome: DeletionRequestOutcome;
    try {
      outcome = await requestAccountDeletion();
    } catch {
      outcome = "failed";
    } finally {
      setBusy(false);
    }
    if (outcome === "failed") {
      toast.show(deletionRequestNotice(outcome));
      return;
    }
    // 신청했거나(requested) 서버가 토큰을 받지 않아(signedOut) 로그아웃된 마이로 간다.
    setConfirming(false);
    if (router.canDismiss()) router.dismissAll();
    router.navigate("/my");
    toast.show(deletionRequestNotice(outcome));
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          계정 삭제
        </Text>
        <View style={styles.side} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text role="heading" aria-level={2} style={styles.lead}>
          {"계정을 삭제하면\n되돌릴 수 없어요"}
        </Text>
        {rows === null ? (
          <ActivityIndicator aria-label="삭제되는 자료를 불러오는 중" color={INK} />
        ) : (
          <View style={styles.card}>
            {rows.map((row, index) => {
              const mail = row.key === "paidGold" && operatorEmail ? operatorEmail : null;
              const content = (
                <>
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  <Text style={styles.badge}>{row.badge}</Text>
                </>
              );
              const style = StyleSheet.flatten([styles.row, index > 0 && styles.divider]);
              return mail ? (
                <Pressable
                  key={row.key}
                  role="button"
                  onPress={() => void openMail(mail)}
                  style={style}
                >
                  {content}
                </Pressable>
              ) : (
                <View key={row.key} style={style}>
                  {content}
                </View>
              );
            })}
          </View>
        )}
        <Text style={styles.note}>{DELETION_NOTE}</Text>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          role="button"
          disabled={rows === null}
          onPress={() => setConfirming(true)}
          style={[styles.submit, rows === null && styles.busy]}
        >
          <Text style={styles.submitLabel}>계정 삭제 신청</Text>
        </Pressable>
      </View>
      <ConfirmSheet
        visible={confirming}
        title="계정 삭제를 신청할까요?"
        action="계정 삭제 신청"
        busy={busy}
        onConfirm={() => void request()}
        onClose={() => setConfirming(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  side: { width: 40, alignItems: "flex-start" },
  backIcon: { fontSize: 28, color: INK },
  headerTitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: INK },
  body: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24, gap: 18 },
  lead: { fontSize: 22, lineHeight: 30, fontWeight: "700", color: INK },
  card: { paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: LINE },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 16,
    gap: 12,
  },
  divider: { borderTopWidth: 1, borderTopColor: LINE },
  rowLabel: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "600", color: INK },
  badge: {
    flexShrink: 1,
    maxWidth: "50%",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
    backgroundColor: "#F4F3F1",
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    color: SUB,
    textAlign: "center",
  },
  note: { fontSize: 13, lineHeight: 20, color: SUB },
  footer: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 24 },
  submit: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: DANGER,
  },
  busy: { opacity: 0.6 },
  submitLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
