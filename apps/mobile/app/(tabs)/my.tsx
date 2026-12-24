import { MY_POSTS_LABEL, POST_SAVE_LABEL, savedCountLabel } from "@nuno/feed";
import { PRESET_TWINS, type PresetTwinKey } from "@nuno/twin";
import { Link, Tabs, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  lastReadAccount,
  lastReadMine,
  loadAccount,
  onAccountChange,
  type AccountState,
} from "../../src/composition/account";
import { canUseFeed, lastReadFeedOn, loadMyPosts, loadSavedPostCount } from "../../src/composition/feed";
import { loadLooks } from "../../src/composition/lookbook";
import { loadOpenShareLinkCount } from "../../src/composition/share";
import { loadCurrentTwin } from "../../src/composition/twin";
import { useGoldCharge } from "../../src/ui/gold-charge";
import { BodyIcon, BookIcon, BookmarkIcon, LinkIcon, PostsIcon, SettingsIcon } from "../../src/ui/line-icon";
import { useProfile } from "../../src/ui/profile-gate";
import { COLOR, RADIUS, SIZE, SPACE, TEXT } from "../../src/ui/theme";
import { useProfileEditor } from "../../src/ui/use-profile-editor";
import { TwinFace } from "../../src/ui/twin-face";
import { Text } from "../../src/ui/text";

const GOLD_UNREAD = "불러오지 못했어요";

// 마이: 머리 줄 왼쪽 「마이」, 오른쪽 선 톱니 「설정」. 그 아래 얼굴 원, 이름, 스타일 해시태그 칩, 소개, 프로필 링크.
// 생년월일은 보이지 않는다. 고치기는 「프로필 편집」 시트와 해시태그 칩을 누르면 뜨는 「내 해시태그」 시트로 한다.
// 가입 뒤에는 「내 골드」 카드(오른쪽 「충전」), 가입 전에는 그 자리에 「골드 충전」 줄을 둔다. 충전 스위치가 꺼지면 충전 버튼을 숨긴다.
// 메뉴 행은 내 트윈 수, 내 룩북 수, 내 게시물 수, 저장한 게시물 수, 열린 공유 링크 수를 보인다. 「내 공유 링크」 는 가입 뒤에만 있다.
// 「내 게시물」 과 「게시물 저장」 은 피드가 열렸을 때(2차 출시 범위, 로그인, 피드 스위치)만 있다.
export default function MyScreen() {
  const { profile } = useProfile();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [account, setAccount] = useState<AccountState | null>(lastReadAccount);
  const [twin, setTwin] = useState<PresetTwinKey | null>(null);
  const [bookCount, setBookCount] = useState<number | null>(null);
  const [openLinks, setOpenLinks] = useState<number | null>(null);
  const [feedOn, setFeedOn] = useState(() => lastReadFeedOn() === true);
  const [postCount, setPostCount] = useState<number | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  // 골드를 읽지 못했으면 앞서 읽은 골드를 그대로 둔다. 카드가 사라져 아래 메뉴가 옮겨 가지 않게 한다.
  const reloadAccount = useCallback(
    () =>
      void loadAccount().then((next) =>
        setAccount((prev) =>
          next.signedIn && next.gold === null && prev?.signedIn ? { ...next, gold: prev.gold } : next,
        ),
      ),
    [],
  );
  const reload = useCallback(() => {
    reloadAccount();
    loadCurrentTwin().then(setTwin, () => setTwin(null));
    loadLooks().then(
      // 서버를 읽지 못하면 0권 대신 수를 비운다
      (shelf) => setBookCount(shelf.serverRead ? shelf.books.length : null),
      () => setBookCount(null),
    );
    void loadOpenShareLinkCount().then(setOpenLinks);
    void canUseFeed().then(
      (on) => {
        setFeedOn(on);
        if (on) {
          void loadMyPosts(null).then((page) => setPostCount(page?.count ?? null));
          void loadSavedPostCount().then(setSavedCount);
        } else {
          setPostCount(null);
          setSavedCount(null);
        }
      },
      () => setFeedOn(false),
    );
  }, [reloadAccount]);
  useFocusEffect(reload);
  useEffect(() => onAccountChange(reload), [reload]);
  const charge = useGoldCharge();
  const { details, openEdit, openTags, sheets } = useProfileEditor();
  const links = details?.profileLinks ?? [];
  // 읽기 전에는 지난번 값으로 카드와 줄의 자리를 잡아 둔다. 늦게 끼어들면 아래 메뉴가 밀려 누르던 줄이 빗나간다.
  const mine = account ?? lastReadMine();

  const goldText = account ? (account.gold ? `${account.gold.balance}골드` : GOLD_UNREAD) : "";

  return (
    <View style={styles.screen}>
      <Tabs.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <Text role="heading" aria-level={1} style={styles.title}>
            마이
          </Text>
          <Pressable
            role="button"
            aria-label="설정"
            onPress={() => router.push("/settings")}
            style={styles.iconButton}
          >
            <SettingsIcon color={COLOR.ink} testID="설정 아이콘" />
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.profileRow}>
          <View testID="my-twin-face" style={styles.face}>
            {twin ? <TwinFace twinKey={twin} size={FACE} /> : null}
          </View>
          <View style={styles.profileText}>
            {profile.displayName ? (
              <Text style={styles.name} numberOfLines={1}>
                {profile.displayName}
              </Text>
            ) : (
              <Pressable role="button" onPress={openEdit}>
                <Text style={[styles.name, styles.namePlaceholder]}>이름 정하기</Text>
              </Pressable>
            )}
            {/* 해시태그 칩 줄을 누르면 「내 해시태그」 시트가 뜬다. 고른 것이 없으면 칩 하나로 고르기를 연다. */}
            <Pressable
              role="button"
              aria-label={profile.styleTags.length ? "해시태그 바꾸기" : "내 해시태그 고르기"}
              hitSlop={{ top: 6, bottom: 10 }}
              onPress={openTags}
              style={styles.tags}
            >
              {profile.styleTags.length === 0 ? (
                <Text style={styles.tag}>+ 해시태그 고르기</Text>
              ) : (
                profile.styleTags.map((tag) => (
                  <Text key={tag} style={styles.tag}>
                    #{tag}
                  </Text>
                ))
              )}
            </Pressable>
          </View>
        </View>

        {details?.bio ? <Text style={styles.bio}>{details.bio}</Text> : null}
        {links.length > 0 ? (
          <View aria-label="프로필 링크" style={styles.links}>
            {links.map((link) => (
              <Text key={link} style={styles.link} numberOfLines={1}>
                {link}
              </Text>
            ))}
          </View>
        ) : null}

        <Pressable role="button" onPress={openEdit} style={styles.editButton}>
          <Text style={styles.editLabel}>프로필 편집</Text>
        </Pressable>

        {mine?.signedIn ? (
          <View style={styles.goldCard}>
            <Pressable
              role="button"
              aria-label={`내 골드 ${goldText}`.trim()}
              onPress={() => router.push("/gold")}
              style={styles.goldText}
            >
              <Text style={styles.goldLabel}>내 골드</Text>
              <Text style={account?.gold ? styles.goldValue : styles.goldUnread}>{goldText || " "}</Text>
            </Pressable>
            {mine.chargeOn ? (
              <Pressable role="button" onPress={() => charge.open()} style={styles.chargeButton}>
                <Text style={styles.chargeButtonLabel}>충전</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {mine && !mine.signedIn && mine.chargeOn ? (
          <Pressable role="button" onPress={() => charge.open()} style={styles.chargeRow}>
            <Text style={styles.chargeLabel}>골드 충전</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ) : null}

        <View style={styles.menu}>
          <MenuRow
            first
            icon={<BodyIcon color={COLOR.ink} />}
            label="내 트윈"
            value={`${PRESET_TWINS.length}명`}
            onPress={() => router.navigate("/fitting/twin")}
          />
          <MenuRow
            icon={<BookIcon color={COLOR.ink} />}
            label="내 룩북"
            value={bookCount === null ? null : `${bookCount}권`}
            onPress={() => router.navigate("/fitting/lookbook")}
          />
          {feedOn ? (
            <MenuRow
              icon={<PostsIcon color={COLOR.ink} />}
              label={MY_POSTS_LABEL}
              value={postCount === null ? null : savedCountLabel(postCount)}
              onPress={() => router.push("/my-posts")}
            />
          ) : null}
          {feedOn ? (
            <MenuRow
              icon={<BookmarkIcon color={COLOR.ink} hole={COLOR.canvas} />}
              label={POST_SAVE_LABEL}
              value={savedCount === null ? null : savedCountLabel(savedCount)}
              onPress={() => router.push("/saved-posts")}
            />
          ) : null}
          {mine?.signedIn ? (
            <MenuRow
              icon={<LinkIcon color={COLOR.ink} />}
              label="내 공유 링크"
              value={openLinks === null ? null : `${openLinks}개`}
              onPress={() => router.push("/share-links")}
            />
          ) : null}
        </View>

        {__DEV__ ? (
          <Link href="/dev/storage" asChild>
            <Pressable role="link" style={styles.devRow}>
              <Text style={styles.devLabel}>저장소 보기</Text>
              <Text style={styles.devHint}>개발 빌드에서만 보인다</Text>
            </Pressable>
          </Link>
        ) : null}
      </ScrollView>

      {sheets}
      {charge.sheets}
    </View>
  );
}

/** 마이 메뉴 행: 선 아이콘 24, 이름, 오른쪽 숫자와 › */
function MenuRow({
  icon,
  label,
  value,
  onPress,
  first = false,
}: {
  icon: ReactNode;
  label: string;
  value: string | null;
  onPress: () => void;
  first?: boolean;
}) {
  return (
    <Pressable
      role="button"
      aria-label={value ? `${label} ${value}` : label}
      onPress={onPress}
      style={StyleSheet.flatten([styles.menuRow, !first && styles.menuDivider])}
    >
      {icon}
      <Text style={styles.menuLabel}>{label}</Text>
      {value ? <Text style={styles.menuValue}>{value}</Text> : null}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const FACE = 64;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  header: { backgroundColor: COLOR.canvas },
  headerRow: {
    height: SIZE.header,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: SPACE.gutter,
    paddingRight: SPACE.s4,
  },
  title: { ...TEXT.screen, color: COLOR.ink },
  iconButton: {
    width: SIZE.hit,
    height: SIZE.hit,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    paddingHorizontal: SPACE.gutter,
    paddingTop: SPACE.s16,
    paddingBottom: SPACE.s32,
    gap: SPACE.s16,
  },
  profileRow: { flexDirection: "row", alignItems: "center", gap: SPACE.s16 },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    overflow: "hidden",
    backgroundColor: COLOR.neutral,
  },
  profileText: { flex: 1, gap: SPACE.s8 },
  name: { fontSize: 20, lineHeight: 28, fontWeight: "700", color: COLOR.ink },
  namePlaceholder: { color: COLOR.muted },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.s8, alignSelf: "flex-start" },
  tag: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    overflow: "hidden",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
    color: COLOR.sub,
    backgroundColor: COLOR.neutral,
  },
  bio: { ...TEXT.body, color: COLOR.ink },
  links: { gap: SPACE.s4 },
  link: { fontSize: 14, color: COLOR.sub },
  editButton: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.button,
    backgroundColor: COLOR.neutral,
  },
  editLabel: { ...TEXT.button, fontSize: 15, color: COLOR.ink },
  goldCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.card,
    backgroundColor: COLOR.neutral,
  },
  goldText: { flex: 1, gap: 2, paddingVertical: 18, paddingLeft: 20 },
  goldLabel: { ...TEXT.caption, color: COLOR.sub },
  goldValue: { fontSize: 24, lineHeight: 32, fontWeight: "700", color: COLOR.ink },
  goldUnread: { fontSize: 16, lineHeight: 32, fontWeight: "600", color: COLOR.sub },
  chargeButton: {
    height: 36,
    marginRight: 16,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLOR.ink,
  },
  chargeButtonLabel: { fontSize: 14, fontWeight: "600", color: "#fff" },
  chargeRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: RADIUS.card,
    backgroundColor: COLOR.neutral,
  },
  chargeLabel: { flex: 1, fontSize: 16, fontWeight: "700", color: COLOR.ink },
  chevron: { fontSize: 22, color: COLOR.muted },
  menu: { marginTop: SPACE.s8 },
  menuRow: { height: SIZE.row, flexDirection: "row", alignItems: "center", gap: SPACE.s12 },
  menuDivider: { borderTopWidth: 1, borderTopColor: COLOR.line },
  menuLabel: { flex: 1, fontSize: 16, color: COLOR.ink },
  menuValue: { ...TEXT.body, color: COLOR.muted },
  devRow: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLOR.line,
    gap: 2,
  },
  devLabel: { fontSize: 16 },
  devHint: { fontSize: 12, color: COLOR.muted },
});
