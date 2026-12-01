import { PROFILE_LINKS_MAX } from "@nuno/profile";
import { Link, Tabs, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { loadAccount, onAccountChange, type AccountState } from "../../src/composition/account";
import { EmptyScreen } from "../../src/ui/empty-screen";
import { useGoldCharge } from "../../src/ui/gold-charge";
import { useProfile } from "../../src/ui/profile-gate";
import { useProfileEditor } from "../../src/ui/use-profile-editor";

// 마이 프로필: 이름, 소개, 스타일 해시태그, 프로필 링크를 보인다. 생년월일은 보이지 않는다.
// 「프로필 편집」 과 「내 해시태그」 시트로 고친다. 프로필은 이 기기에만 저장한다.
// 머리 오른쪽에 「설정」 을 둔다. 가입 뒤에는 프로필 아래 「내 골드」 카드를 둔다.
// 가입 전에는 「내 골드」 카드 자리에 「골드 충전」 줄을 둔다. 충전 스위치가 꺼지면 숨긴다.
export default function MyScreen() {
  const { profile } = useProfile();
  const router = useRouter();
  const [account, setAccount] = useState<AccountState | null>(null);
  const reloadAccount = useCallback(() => void loadAccount().then(setAccount), []);
  useFocusEffect(reloadAccount);
  useEffect(() => onAccountChange(reloadAccount), [reloadAccount]);
  const charge = useGoldCharge();
  const { details, openEdit, openTags, sheets } = useProfileEditor();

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
          <Pressable role="button" onPress={openEdit} style={styles.nameRow}>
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
        <Pressable role="button" onPress={openTags} style={styles.tagsButton}>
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
            <Pressable role="button" onPress={openEdit} style={styles.linkAdd}>
              <Text style={styles.linkAddLabel}>링크 추가</Text>
            </Pressable>
          ) : null}
        </View>

        <Pressable role="button" onPress={openEdit} style={styles.editButton}>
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

      {sheets}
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
