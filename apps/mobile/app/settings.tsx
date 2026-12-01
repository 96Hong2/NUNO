import { consentNeeded } from "@nuno/generation";
import { shareLinksRowSub } from "@nuno/share";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  loadAccount,
  loadPhotoRetention,
  onAccountChange,
  signOut,
  withdrawConsent,
  type AccountState,
} from "../src/composition/account";
import { businessRows, legalInfo, openLink, openMail } from "../src/composition/legal";
import { loadBlocks } from "../src/composition/safety";
import { loadMyShareLinks, openLinkCount } from "../src/composition/share";
import { useAppToast } from "../src/ui/app-toast";
import { ConfirmSheet } from "../src/ui/generate-sheets";
import { useRestorePurchases } from "../src/ui/gold-charge";
import { OverlaySheet } from "../src/ui/overlay-sheet";

const INK = "#151314";
const SUB = "#5F5C56";

type RetentionLoad = { kind: "loading" } | { kind: "ready"; days: number } | { kind: "failed" };

// 설정: 「개인정보와 안전」 의 완성 룩 만들기 동의, 사진 보관 안내, 내 공유 링크, 차단 목록, 개인정보 처리방침,
// 「계정」 의 구매 내역 복원, 로그아웃, 계정 삭제, 「약관과 사업자 정보」 의 이용약관, 사업자 정보, 운영자 연락처.
// 가입 전에는 「약관과 사업자 정보」 만 보인다. 값이 없는 약관 줄은 이름만 보이고 눌리지 않는다.
// 「구매 내역 복원」 은 충전 스위치가 꺼져도 보인다. 이미 결제한 골드를 받는 길이다.
export default function SettingsScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [account, setAccount] = useState<AccountState | null>(null);
  const [sheet, setSheet] = useState<"withdraw" | "signOut" | "retention" | "business" | null>(
    null,
  );
  const legal = legalInfo();
  const business = businessRows(legal);
  const [busy, setBusy] = useState(false);
  const [retention, setRetention] = useState<RetentionLoad>({ kind: "loading" });
  const { restore, busy: restoring } = useRestorePurchases();

  const [blockCount, setBlockCount] = useState<number | null>(null);
  const [openLinks, setOpenLinks] = useState<number | null>(null);
  const reload = useCallback(() => {
    void loadAccount().then(setAccount);
    void loadBlocks().then((blocks) => setBlockCount(blocks ? blocks.length : null));
    void loadMyShareLinks().then((links) => setOpenLinks(links ? openLinkCount(links) : null));
  }, []);
  useFocusEffect(reload);
  useEffect(() => onAccountChange(reload), [reload]);

  // 「사진 보관 안내」 는 열 때마다 서버 값을 다시 읽는다. 서버가 보관 기간을 바꾸면 다음에 열 때 바뀐다.
  const loadRetention = useCallback(() => {
    setRetention({ kind: "loading" });
    void loadPhotoRetention().then(
      (days) => setRetention(days === null ? { kind: "failed" } : { kind: "ready", days }),
      () => setRetention({ kind: "failed" }),
    );
  }, []);
  const openRetention = () => {
    loadRetention();
    setSheet("retention");
  };

  const agreed = account?.signedIn ? !consentNeeded(account.consent) : false;
  const back = () => (router.canGoBack() ? router.back() : router.replace("/my"));

  // 성공일 때만 시트를 닫고 성공 알림을 띄운다. 실패하면 시트를 열어 둔 채 실패 알림이다.
  const confirm = async (task: () => Promise<boolean>, ok: string, fail: string) => {
    if (busy) return;
    setBusy(true);
    let done: boolean;
    try {
      done = await task();
    } catch {
      done = false;
    } finally {
      setBusy(false);
    }
    if (!done) {
      toast.show(fail);
      return;
    }
    setSheet(null);
    toast.show(ok);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          설정
        </Text>
        <View style={styles.side} />
      </View>
      {account?.signedIn ? (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.section}>개인정보와 안전</Text>
          <View style={styles.card}>
            <Pressable
              role="button"
              onPress={() =>
                agreed
                  ? setSheet("withdraw")
                  : router.push({ pathname: "/generate/consent", params: { from: "settings" } })
              }
              style={styles.row}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>완성 룩 만들기 동의</Text>
                <Text style={styles.rowSub}>{agreed ? "동의함" : "동의하지 않음"}</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <Pressable role="button" onPress={openRetention} style={[styles.row, styles.divider]}>
              <Text style={[styles.rowTitle, styles.rowText]}>사진 보관 안내</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <Pressable
              role="button"
              aria-label="내 공유 링크"
              onPress={() => router.push("/share-links")}
              style={[styles.row, styles.divider]}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>내 공유 링크</Text>
                {openLinks === null ? null : (
                  <Text style={styles.rowSub}>{shareLinksRowSub(openLinks)}</Text>
                )}
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <Pressable
              role="button"
              aria-label={blockCount === null ? "차단 목록" : `차단 목록 ${blockCount}명`}
              onPress={() => router.push("/blocks")}
              style={[styles.row, styles.divider]}
            >
              <Text style={[styles.rowTitle, styles.rowText]}>차단 목록</Text>
              {blockCount === null ? null : <Text style={styles.rowValue}>{blockCount}명</Text>}
              <Text style={styles.chevron}>›</Text>
            </Pressable>
            <LinkRow
              title="개인정보 처리방침"
              onPress={legal.privacyUrl ? () => void openLink(legal.privacyUrl ?? "") : null}
            />
          </View>
          <Text style={styles.section}>계정</Text>
          <View style={styles.card}>
            <Pressable role="button" disabled={restoring} onPress={restore} style={styles.row}>
              <Text style={[styles.rowTitle, styles.rowText]}>구매 내역 복원</Text>
              {restoring ? <ActivityIndicator color={INK} /> : null}
            </Pressable>
            <Pressable
              role="button"
              onPress={() => setSheet("signOut")}
              style={[styles.row, styles.divider]}
            >
              <Text style={styles.rowTitle}>로그아웃</Text>
            </Pressable>
            <Pressable
              role="button"
              onPress={() => router.push("/account-deletion")}
              style={[styles.row, styles.divider]}
            >
              <Text style={[styles.rowTitle, styles.rowText]}>계정 삭제</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </View>
          <LegalSection
            termsUrl={legal.termsUrl}
            operatorEmail={legal.operatorEmail}
            onBusiness={business ? () => setSheet("business") : null}
          />
        </ScrollView>
      ) : null}
      {account && !account.signedIn ? (
        <ScrollView contentContainerStyle={styles.body}>
          <LegalSection
            termsUrl={legal.termsUrl}
            operatorEmail={legal.operatorEmail}
            onBusiness={business ? () => setSheet("business") : null}
          />
        </ScrollView>
      ) : null}

      <ConfirmSheet
        visible={sheet === "withdraw"}
        title="동의를 철회할까요?"
        body="철회하면 다음 「이대로 입히기」 때 다시 물어요. 이미 만든 완성 룩은 그대로예요"
        action="동의 철회"
        busy={busy}
        onConfirm={() =>
          void confirm(
            withdrawConsent,
            "동의를 철회했어요",
            "동의를 철회하지 못했어요. 잠시 후 다시 시도해 주세요",
          )
        }
        onClose={() => setSheet(null)}
      />
      <OverlaySheet
        visible={sheet === "retention"}
        title="사진 보관 안내"
        onClose={() => setSheet(null)}
      >
        <Text style={styles.sheetText}>
          옷 추가에 쓴 원본 사진은 배경을 지운 뒤 기기에서 삭제해요.
        </Text>
        {retention.kind === "ready" ? (
          <Text style={styles.sheetText}>
            {`AI 업체 서버의 보관 기간은 ${retention.days}일이에요.`}
          </Text>
        ) : null}
        {retention.kind === "loading" ? (
          <ActivityIndicator aria-label="보관 기간을 불러오는 중" color={INK} />
        ) : null}
        {retention.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>보관 기간을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={loadRetention} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        <Text style={styles.sheetText}>
          옷은 배경을 지운 이미지만 저장해요. 트윈은 고른 기본 트윈만 저장해요.
        </Text>
      </OverlaySheet>
      <OverlaySheet
        visible={sheet === "business"}
        title="사업자 정보"
        onClose={() => setSheet(null)}
      >
        {(business ?? []).map((row) => (
          <View key={row.label} style={styles.infoRow}>
            <Text style={styles.infoLabel}>{row.label}</Text>
            <Text style={styles.infoValue}>{row.value}</Text>
          </View>
        ))}
      </OverlaySheet>
      <ConfirmSheet
        visible={sheet === "signOut"}
        title="로그아웃할까요?"
        body="옷장과 「내 코디」 는 이 휴대폰에 남아요"
        action="로그아웃"
        busy={busy}
        onConfirm={() =>
          void confirm(
            signOut,
            "로그아웃했어요",
            "로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요",
          )
        }
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

/** 누르면 바깥 주소를 여는 줄. 값이 없으면(onPress null) 이름만 보이고 눌리지 않는다 */
function LinkRow({
  title,
  sub,
  onPress,
  first = false,
}: {
  title: string;
  sub?: string | null;
  onPress: (() => void) | null;
  first?: boolean;
}) {
  return (
    <Pressable
      role="button"
      disabled={onPress === null}
      aria-disabled={onPress === null}
      onPress={onPress ?? undefined}
      style={StyleSheet.flatten([styles.row, !first && styles.divider])}
    >
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
      {onPress ? <Text style={styles.chevron}>›</Text> : null}
    </Pressable>
  );
}

/** 「약관과 사업자 정보」 묶음. 가입 전에도 보인다 */
function LegalSection({
  termsUrl,
  operatorEmail,
  onBusiness,
}: {
  termsUrl: string | null;
  operatorEmail: string | null;
  onBusiness: (() => void) | null;
}) {
  return (
    <>
      <Text style={styles.section}>약관과 사업자 정보</Text>
      <View style={styles.card}>
        <LinkRow first title="이용약관" onPress={termsUrl ? () => void openLink(termsUrl) : null} />
        <LinkRow title="사업자 정보" onPress={onBusiness} />
        <LinkRow
          title="운영자 연락처"
          sub={operatorEmail}
          onPress={operatorEmail ? () => void openMail(operatorEmail) : null}
        />
      </View>
    </>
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
  body: { paddingHorizontal: 20, paddingBottom: 40, gap: 10 },
  section: { fontSize: 13, fontWeight: "700", color: SUB, marginTop: 14 },
  card: { paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: "#EDECEA" },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 16, gap: 12 },
  rowText: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 16, fontWeight: "600", color: INK },
  rowSub: { fontSize: 13, color: SUB },
  rowValue: { fontSize: 14, color: SUB },
  chevron: { fontSize: 22, color: "#B5B2AC" },
  divider: { borderTopWidth: 1, borderTopColor: "#EDECEA" },
  sheetText: { fontSize: 14, lineHeight: 22, color: INK },
  infoRow: { flexDirection: "row", gap: 12, paddingVertical: 6 },
  infoLabel: { width: 128, fontSize: 14, lineHeight: 21, color: SUB },
  infoValue: { flex: 1, fontSize: 14, lineHeight: 21, color: INK },
  missing: {
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#EDECEA",
  },
  missingText: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: INK },
  retry: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#F4F3F1",
  },
  retryLabel: { fontSize: 14, fontWeight: "700", color: INK },
});
