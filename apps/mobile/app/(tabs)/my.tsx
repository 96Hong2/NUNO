import { PROFILE_LINKS_MAX, type ProfileDetails, type ProfileEdit } from "@nuno/profile";
import { Link, Tabs, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { loadAccount, onAccountChange, type AccountState } from "../../src/composition/account";
import {
  loadProfileDetails,
  saveStyleChoice,
  submitProfileEdit,
} from "../../src/composition/profile";
import { useAppToast } from "../../src/ui/app-toast";
import { EmptyScreen } from "../../src/ui/empty-screen";
import { useGoldCharge } from "../../src/ui/gold-charge";
import { ProfileEditSheet, StyleTagsSheet, type ProfileDraft } from "../../src/ui/profile-sheets";
import { useProfile } from "../../src/ui/profile-gate";

type MySheet = { kind: "edit" } | { kind: "tags"; from: "my" | "edit"; key: number } | null;

// 마이 프로필: 이름, 소개, 스타일 해시태그, 프로필 링크를 보인다. 생년월일은 보이지 않는다.
// 「프로필 편집」 과 「내 해시태그」 시트로 고친다. 프로필은 이 기기에만 저장한다.
// 머리 오른쪽에 「설정」 을 둔다. 가입 전 설정은 「약관과 사업자 정보」 만 보인다. 가입 뒤에는 프로필 아래 「내 골드」 카드를 둔다.
// 가입 전에는 「내 골드」 카드 자리에 「골드 충전」 줄을 둔다. 충전 스위치가 꺼지면 숨긴다.
export default function MyScreen() {
  const { profile, refresh } = useProfile();
  const router = useRouter();
  const toast = useAppToast();
  const [account, setAccount] = useState<AccountState | null>(null);
  const reloadAccount = useCallback(() => void loadAccount().then(setAccount), []);
  useFocusEffect(reloadAccount);
  useEffect(() => onAccountChange(reloadAccount), [reloadAccount]);
  const charge = useGoldCharge();

  // null 은 아직 읽지 못한 상태다. 읽지 못한 채 「프로필 편집」 을 열면 저장된 소개와 링크를 지울 수 있어 막는다.
  const [details, setDetails] = useState<ProfileDetails | null>(null);
  const readDetails = useCallback(async (): Promise<ProfileDetails | null> => {
    try {
      const loaded = await loadProfileDetails();
      setDetails(loaded);
      return loaded;
    } catch {
      toast.show("프로필을 불러오지 못했어요");
      return null;
    }
  }, [toast]);
  const reloadDetails = useCallback(() => void readDetails(), [readDetails]);
  useFocusEffect(reloadDetails);

  const [sheet, setSheet] = useState<MySheet>(null);
  const [draft, setDraft] = useState<ProfileDraft>({
    displayName: "",
    bio: "",
    profileLinks: [],
    linkInput: "",
  });
  const [busy, setBusy] = useState(false);

  const openEdit = async () => {
    const saved = details ?? (await readDetails());
    if (!saved) return;
    setDraft({
      displayName: profile.displayName ?? "",
      bio: saved.bio ?? "",
      profileLinks: [...saved.profileLinks],
      linkInput: "",
    });
    setSheet({ kind: "edit" });
  };
  const openTags = (from: "my" | "edit") => setSheet({ kind: "tags", from, key: Date.now() });

  const saveEdit = async (edit: ProfileEdit) => {
    if (busy) return;
    setBusy(true);
    try {
      await submitProfileEdit(edit);
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
      return;
    }
    setSheet(null);
    toast.show("프로필을 저장했어요");
    setBusy(false);
    // 저장은 끝났다. 다시 읽기가 실패해도 저장을 되돌리지 않고, 읽기 실패 알림만 띄운다.
    await refresh().catch(() => undefined);
    await readDetails();
  };

  const saveTags = async (tags: string[]) => {
    if (busy || sheet?.kind !== "tags") return;
    const back = sheet.from;
    setBusy(true);
    try {
      await saveStyleChoice(tags);
      await refresh();
      setSheet(back === "edit" ? { kind: "edit" } : null);
      toast.show("내 해시태그를 저장했어요");
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const closeTags = () =>
    setSheet(sheet?.kind === "tags" && sheet.from === "edit" ? { kind: "edit" } : null);

  return (
    <View style={styles.screen}>
      <EmptyScreen title="마이">
        <Tabs.Screen
          options={{
            headerRight: () => (
              <Pressable
                role="button"
                aria-label="설정"
                hitSlop={8}
                onPress={() => router.push("/settings")}
                style={styles.gear}
              >
                <Text style={styles.gearIcon}>⚙</Text>
              </Pressable>
            ),
          }}
        />
        {profile.displayName ? (
          <Text style={styles.name} numberOfLines={1}>
            {profile.displayName}
          </Text>
        ) : (
          <Pressable role="button" onPress={() => void openEdit()} style={styles.nameRow}>
            <Text style={styles.namePlaceholder}>이름 정하기</Text>
          </Pressable>
        )}
        {details?.bio ? <Text style={styles.bio}>{details.bio}</Text> : null}

        <View aria-label="스타일 해시태그" style={styles.tags}>
          {profile.styleTags.length === 0 ? (
            <Text style={styles.empty}>아직 고른 해시태그가 없어요</Text>
          ) : (
            profile.styleTags.map((tag) => (
              <Text key={tag} style={styles.tag}>
                #{tag}
              </Text>
            ))
          )}
        </View>
        <Pressable role="button" onPress={() => openTags("my")} style={styles.tagsButton}>
          <Text style={styles.tagsLabel}>
            {profile.styleTags.length ? "해시태그 바꾸기 ›" : "내 해시태그 고르기 ›"}
          </Text>
        </Pressable>

        <View aria-label="프로필 링크" style={styles.links}>
          {(details?.profileLinks ?? []).map((link) => (
            <Text key={link} style={styles.link} numberOfLines={1}>
              {link}
            </Text>
          ))}
          {/* 읽기 전에도 보여 둔다. 읽은 뒤 줄이 생기면 아래 「프로필 편집」 이 밀려 누르는 자리가 바뀐다. */}
          {(details?.profileLinks.length ?? 0) < PROFILE_LINKS_MAX ? (
            <Pressable role="button" onPress={() => void openEdit()} style={styles.linkAdd}>
              <Text style={styles.linkAddLabel}>링크 추가</Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable role="button" onPress={() => void openEdit()} style={styles.editButton}>
          <Text style={styles.editLabel}>프로필 편집</Text>
        </Pressable>

        {account?.signedIn && account.gold ? (
          <Pressable
            role="button"
            aria-label={`내 골드 ${account.gold.balance}골드`}
            onPress={() => router.push("/gold")}
            style={styles.goldCard}
          >
            <Text style={styles.goldLabel}>내 골드</Text>
            <Text style={styles.goldValue}>{account.gold.balance}골드</Text>
          </Pressable>
        ) : null}
        {account && !account.signedIn && account.chargeOn ? (
          <Pressable role="button" onPress={() => charge.open()} style={styles.chargeRow}>
            <Text style={styles.chargeLabel}>골드 충전</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ) : null}

        {__DEV__ ? (
          <Link href="/dev/storage" asChild>
            <Pressable role="link" style={styles.devRow}>
              <Text style={styles.devLabel}>저장소 보기</Text>
              <Text style={styles.devHint}>개발 빌드에서만 보인다</Text>
            </Pressable>
          </Link>
        ) : null}
      </EmptyScreen>

      <ProfileEditSheet
        visible={sheet?.kind === "edit"}
        draft={draft}
        styleTags={profile.styleTags}
        busy={busy}
        onChange={setDraft}
        onPickTags={() => openTags("edit")}
        onSave={(edit) => void saveEdit(edit)}
        onClose={() => setSheet(null)}
      />
      {sheet?.kind === "tags" ? (
        <StyleTagsSheet
          key={sheet.key}
          visible
          initial={profile.styleTags}
          busy={busy}
          onSave={(tags) => void saveTags(tags)}
          onClose={closeTags}
        />
      ) : null}
      {charge.sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  editButton: {
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#d0d0d0",
  },
  editLabel: { fontSize: 14, fontWeight: "600", color: "#151314" },
  bio: { fontSize: 15, lineHeight: 22, color: "#333" },
  links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  linkAdd: { paddingVertical: 2 },
  linkAddLabel: { fontSize: 14, color: "#5F5C56", textDecorationLine: "underline" },
  link: { fontSize: 14, color: "#5F5C56" },
  tagsButton: { alignSelf: "flex-start", paddingVertical: 4 },
  tagsLabel: { fontSize: 14, fontWeight: "600", color: "#151314", textDecorationLine: "underline" },
  nameRow: { paddingVertical: 4 },
  name: { fontSize: 22, fontWeight: "700" },
  namePlaceholder: { fontSize: 22, fontWeight: "700", color: "#999" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tag: {
    fontSize: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: "#f2f2f2",
  },
  empty: { fontSize: 14, color: "#777" },
  gear: { marginRight: 16, padding: 4 },
  gearIcon: { fontSize: 22, color: "#151314" },
  goldCard: {
    gap: 4,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: "#F4F3F1",
  },
  chargeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 16,
    backgroundColor: "#F4F3F1",
  },
  chargeLabel: { flex: 1, fontSize: 16, fontWeight: "700", color: "#151314" },
  chevron: { fontSize: 22, color: "#B5B2AC" },
  goldLabel: { fontSize: 13, color: "#5F5C56" },
  goldValue: { fontSize: 22, fontWeight: "800", color: "#151314" },
  devRow: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d0d0d0",
    gap: 2,
  },
  devLabel: { fontSize: 16 },
  devHint: { fontSize: 12, color: "#777" },
});
