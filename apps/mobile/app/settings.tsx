import { consentNeeded } from "@nuno/generation";
import {
  PROFILE_VISIBILITY_OPTIONS,
  profileVisibilityLabel,
  type ProfileVisibility,
} from "@nuno/profile";
import { shareLinksRowSub } from "@nuno/share";
import type { PresetTwinKey } from "@nuno/twin";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  loadAccount,
  loadAccountVisibility,
  loadPhotoRetention,
  onAccountChange,
  saveAccountVisibility,
  sendInitialAccountVisibility,
  signOut,
  withdrawConsent,
  type AccountState,
  type AccountVisibility,
} from "../src/composition/account";
import { todayKst } from "../src/composition/profile";
import { canResetApp, resetApp } from "../src/composition/app-reset";
import { businessRows, legalInfo, openLink, openMail } from "../src/composition/legal";
import { loadBlocks } from "../src/composition/safety";
import { loadMyShareLinks, openLinkCount } from "../src/composition/share";
import { replayTour } from "../src/composition/profile";
import { loadCurrentTwin } from "../src/composition/twin";
import { useAppToast } from "../src/ui/app-toast";
import { ConfirmSheet } from "../src/ui/generate-sheets";
import { useRestorePurchases } from "../src/ui/gold-charge";
import { SERVER_UNREACHED } from "../src/ui/load-failed";
import { OverlaySheet } from "../src/ui/overlay-sheet";
import { OverlayHeader } from "../src/ui/overlay-screen";
import { Spinner } from "../src/ui/spinner";
import { COLOR, RADIUS, SIZE, SPACE, TEXT } from "../src/ui/theme";
import { useProfile } from "../src/ui/profile-gate";
import { useProfileEditor } from "../src/ui/use-profile-editor";
import { VisibilityChoice } from "../src/ui/lookbook-visibility-sheet";
import { TwinFace } from "../src/ui/twin-face";
import { useTestProviderChoice } from "../src/ui/test-provider-sheet";
import { canChooseTestProvider } from "../src/composition/test-provider";
import { useReleaseScope } from "../src/ui/use-release-scope";
import { Text } from "../src/ui/text";

const SUB = "#5F5C56";

/** 비공개 베타 기간이면 가입 뒤 1차 출시 범위의 「계정」 맨 위에 「비공개 베타 테스트 초대」 줄을 보인다. 정식 출시 때 false 로 내린다 */
const PRIVATE_BETA = true;

type RetentionLoad = { kind: "loading" } | { kind: "ready"; days: number } | { kind: "failed" };

// 설정: 맨 위 프로필 카드(가입 전후 모두, 누르면 「프로필 편집」 시트, 이름이 없으면 「이름 정하기」),
// 「개인정보와 안전」 의 완성 룩 만들기 동의, 사진 보관 안내, 내 공유 링크, 차단 목록, 개인정보 처리방침,
// 「계정」 의 구매 내역 복원, 로그아웃, 계정 삭제, 「약관과 사업자 정보」 의 이용약관, 사업자 정보, 운영자 연락처.
// 프로필 카드 바로 아래 「사용법 다시 보기」 는 가입 전후 모두 보인다. 누르면 홈에서 처음 둘러보기를 다시 연다.
// 가입 전에는 프로필 카드, 「사용법 다시 보기」, 「약관과 사업자 정보」 만 보인다. 값이 없는 약관 줄은 이름만 보이고 눌리지 않는다.
// 「구매 내역 복원」 은 충전 스위치가 꺼져도 보인다. 이미 결제한 골드를 받는 길이다.
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useAppToast();
  const [account, setAccount] = useState<AccountState | null>(null);
  const [sheet, setSheet] = useState<
    "withdraw" | "signOut" | "retention" | "business" | "reset" | "visibility" | null
  >(
    null,
  );
  const legal = legalInfo();
  const business = businessRows(legal);
  const [busy, setBusy] = useState(false);
  const [retention, setRetention] = useState<RetentionLoad>({ kind: "loading" });
  const { restore, busy: restoring } = useRestorePurchases();
  const { profile, refresh } = useProfile();
  const editor = useProfileEditor();
  const [twin, setTwin] = useState<PresetTwinKey | null>(null);

  const providerChoice = useTestProviderChoice();
  const reloadProviders = providerChoice.reload;
  const [blockCount, setBlockCount] = useState<number | null>(null);
  const [openLinks, setOpenLinks] = useState<number | null>(null);
  const [visibility, setVisibility] = useState<AccountVisibility | undefined>(undefined);
  const birthDate = profile?.birthDate ?? null;
  const reload = useCallback(() => {
    void loadAccount().then(setAccount);
    // 계정 공개 범위가 아직 빈 값이고 기기에 생년월일이 있으면 첫 값을 보낸다(이 기기에서 로그인한 경우).
    void loadAccountVisibility().then(async (value) => {
      if (value === null && birthDate !== null) {
        setVisibility((await sendInitialAccountVisibility(birthDate, todayKst())) ?? value);
        return;
      }
      setVisibility(value);
    });
    loadCurrentTwin().then(setTwin, () => setTwin(null));
    void loadBlocks().then((blocks) => setBlockCount(blocks ? blocks.length : null));
    void loadMyShareLinks().then((links) => setOpenLinks(links ? openLinkCount(links) : null));
    if (canChooseTestProvider()) reloadProviders();
  }, [birthDate, reloadProviders]);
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

  // 동의를 읽지 못했으면 값 자리를 비운다. 동의한 사람에게 「동의하지 않음」 으로 보이지 않게 한다.
  const consentLabel =
    account?.consent == null ? "" : consentNeeded(account.consent) ? "동의하지 않음" : "동의함";
  const openConsent = async () => {
    const current = account?.signedIn && account.consent === null ? await loadAccount() : account;
    if (current !== account) setAccount(current);
    if (!current?.signedIn) return;
    if (current.consent === null) toast.show(SERVER_UNREACHED);
    else if (consentNeeded(current.consent)) {
      router.push({ pathname: "/generate/consent", params: { from: "settings" } });
    } else setSheet("withdraw");
  };
  const showVisibility = account?.lookbookVisibilityOn === true;
  const { scope } = useReleaseScope();
  const showBeta = PRIVATE_BETA && scope === "first";

  const chooseVisibility = async (value: ProfileVisibility) => {
    if (busy) return;
    if (value === visibility) {
      setSheet(null);
      return;
    }
    setBusy(true);
    const ok = await saveAccountVisibility(value);
    setBusy(false);
    if (!ok) {
      toast.show("저장하지 못했어요. 다시 시도해 주세요");
      return;
    }
    setVisibility(value);
    setSheet(null);
    toast.show(`공개 범위를 ${profileVisibilityLabel(value)}로 바꿨어요`);
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace("/my"));

  // 성공일 때만 시트를 닫고 성공 알림을 띄운다. 실패하면 시트를 열어 둔 채 실패 알림이다.
  // 「앱 초기화」: 지운 뒤 프로필을 다시 읽으면 루트가 첫 실행 「간편 가입」 으로 보낸다.
  const reset = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await resetApp();
    } catch {
      setBusy(false);
      toast.show("앱을 초기화하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setBusy(false);
    setSheet(null);
    await refresh();
  };
  // 「생성 공급사」 는 서버 계정이 있어야 고른다. 가입 전에는 「앱 초기화」 만 보인다.
  const showProviderRow = account?.signedIn === true && canChooseTestProvider();
  const resetSection = canResetApp() ? (
    <>
      <Text style={styles.section}>시험 도구</Text>
      <View style={styles.card}>
        {showProviderRow ? providerChoice.row : null}
        <Pressable
          role="button"
          onPress={() => setSheet("reset")}
          style={StyleSheet.flatten([styles.row, showProviderRow && styles.divider])}
        >
          <Text style={[styles.rowTitle, styles.rowText, styles.danger]}>앱 초기화</Text>
        </Pressable>
      </View>
    </>
  ) : null;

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

  // 홈으로 돌아가 처음 둘러보기를 안내 첫 장부터 다시 연다. 설정 위에 쌓인 화면을 모두 닫고 홈 탭으로 간다.
  const replay = async () => {
    try {
      await replayTour();
    } catch {
      toast.show("사용법을 다시 열지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    await refresh();
    if (router.canDismiss()) router.dismissAll();
    router.navigate({ pathname: "/home", params: { tour: "replay" } });
  };
  const helpCard = (
    <View style={styles.card}>
      <Pressable role="button" onPress={() => void replay()} style={styles.row}>
        <Text style={[styles.rowTitle, styles.rowText]}>사용법 다시 보기</Text>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
    </View>
  );

  const profileCard = (
    <Pressable
      role="button"
      aria-label="프로필 편집"
      onPress={editor.openEdit}
      style={styles.profileCard}
    >
      <View testID="settings-twin-face" style={styles.profileFace}>
        {twin ? <TwinFace twinKey={twin} size={40} imageTestID="settings-twin-face-image" /> : null}
      </View>
      <View style={styles.rowText}>
        <Text style={styles.profileName} numberOfLines={1}>
          {profile.displayName || "이름 정하기"}
        </Text>
        <Text style={styles.rowSub}>프로필 편집</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <OverlayHeader title="설정" onBack={back} />
      {account?.signedIn ? (
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + SPACE.s16 }]}
        >
          {profileCard}
          {helpCard}
          <Text style={styles.section}>개인정보와 안전</Text>
          <View style={styles.card}>
            {showVisibility ? (
              <Pressable
                role="button"
                aria-label={`공개 범위${visibility === undefined ? "" : ` ${profileVisibilityLabel(visibility)}`}`}
                onPress={() => setSheet("visibility")}
                style={styles.row}
              >
                <Text style={[styles.rowTitle, styles.rowText]}>공개 범위</Text>
                <Text style={styles.rowValue}>
                  {visibility === undefined ? "" : profileVisibilityLabel(visibility)}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ) : null}
            <Pressable
              role="button"
              onPress={() => void openConsent()}
              style={StyleSheet.flatten([styles.row, showVisibility && styles.divider])}
            >
              <Text style={[styles.rowTitle, styles.rowText]}>완성 룩 만들기 동의</Text>
              <Text style={styles.rowValue}>{consentLabel}</Text>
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
            {showBeta ? (
              <View style={styles.row}>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>비공개 베타 테스트 초대</Text>
                  <Text style={styles.rowSub}>초대 코드로 들어왔어요</Text>
                </View>
                <Text style={styles.pill}>참여 중</Text>
              </View>
            ) : null}
            <Pressable
              role="button"
              disabled={restoring}
              aria-label="구매 내역 복원"
              onPress={restore}
              style={StyleSheet.flatten([styles.row, showBeta && styles.divider])}
            >
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>구매 내역 복원</Text>
                <Text style={styles.rowSub}>휴대폰을 바꿨거나 충전한 골드가 안 보일 때 눌러요</Text>
              </View>
              {restoring ? <Spinner color={COLOR.ink} /> : <Text style={styles.chevron}>›</Text>}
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
              <Text style={[styles.rowTitle, styles.rowText, styles.danger]}>계정 삭제</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          </View>
          <LegalSection
            termsUrl={legal.termsUrl}
            operatorEmail={legal.operatorEmail}
            onBusiness={business ? () => setSheet("business") : null}
          />
          {resetSection}
        </ScrollView>
      ) : null}
      {account && !account.signedIn ? (
        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + SPACE.s16 }]}
        >
          {profileCard}
          {helpCard}
          <LegalSection
            termsUrl={legal.termsUrl}
            operatorEmail={legal.operatorEmail}
            onBusiness={business ? () => setSheet("business") : null}
          />
          {resetSection}
        </ScrollView>
      ) : null}

      <OverlaySheet
        visible={sheet === "visibility"}
        title="공개 범위"
        onClose={() => setSheet(null)}
      >
        <View role="radiogroup" style={styles.choices}>
          {PROFILE_VISIBILITY_OPTIONS.map((option) => (
            <VisibilityChoice
              key={option.value}
              label={option.label}
              description={option.description}
              on={(visibility ?? "only_me") === option.value}
              onPress={() => void chooseVisibility(option.value)}
            />
          ))}
        </View>
      </OverlaySheet>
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
          <Spinner aria-label="보관 기간을 불러오는 중" color={COLOR.ink} />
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
      <ConfirmSheet
        visible={sheet === "reset"}
        title="앱 초기화"
        body="이 휴대폰의 옷, 코디, 룩, 트윈 꾸미기와 로그인을 모두 지우고 첫 화면으로 돌아가요. 서버 계정은 그대로예요"
        action="초기화"
        danger
        busy={busy}
        onConfirm={() => void reset()}
        onClose={() => setSheet(null)}
      />
      {editor.sheets}
      {providerChoice.sheet}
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
  // 바탕 위에 테두리 없는 흰 그룹 면을 얹는다.
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  body: { paddingHorizontal: SPACE.gutter, paddingTop: SPACE.s8, gap: SPACE.s8 },
  section: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    color: SUB,
    marginTop: SPACE.s16,
    paddingHorizontal: SPACE.s4,
  },
  card: { paddingHorizontal: SPACE.s16, borderRadius: RADIUS.card, backgroundColor: COLOR.surface },
  row: {
    minHeight: SIZE.row,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACE.s12,
    gap: SPACE.s12,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 22, fontWeight: "400", color: COLOR.ink },
  rowSub: { fontSize: 13, color: SUB },
  rowValue: { ...TEXT.body, color: COLOR.muted },
  danger: { color: COLOR.danger },
  chevron: { fontSize: 22, color: "#B5B2AC" },
  divider: { borderTopWidth: 1, borderTopColor: COLOR.line },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: "hidden",
    fontSize: 13,
    fontWeight: "600",
    color: COLOR.ink,
    backgroundColor: "#F4F3F1",
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.s12,
    padding: SPACE.s16,
    borderRadius: RADIUS.card,
    backgroundColor: COLOR.surface,
  },
  profileFace: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: COLOR.neutral,
  },
  profileName: { fontSize: 17, lineHeight: 24, fontWeight: "700", color: COLOR.ink },
  sheetText: { fontSize: 14, lineHeight: 22, color: COLOR.ink },
  choices: { gap: SPACE.s8 },
  infoRow: { flexDirection: "row", gap: 12, paddingVertical: 6 },
  infoLabel: { width: 128, fontSize: 14, lineHeight: 21, color: SUB },
  infoValue: { flex: 1, fontSize: 14, lineHeight: 21, color: COLOR.ink },
  missing: {
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#EDECEA",
  },
  missingText: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: COLOR.ink },
  retry: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#F4F3F1",
  },
  retryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
});
