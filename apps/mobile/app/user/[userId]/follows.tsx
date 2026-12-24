import {
  emptyFollowText,
  FOLLOW_FAILED,
  followRowLine,
  toggleFollow,
  type FollowListKind,
} from "@nuno/social";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { loadFollowList, setFollowing, type FollowRow } from "../../../src/composition/social";
import { useAppToast } from "../../../src/ui/app-toast";
import { FollowButton } from "../../../src/ui/follow-button";
import { InitialAvatar } from "../../../src/ui/initial-avatar";
import { SearchIcon } from "../../../src/ui/line-icon";
import { LoadFailed } from "../../../src/ui/load-failed";
import { OverlayHeader } from "../../../src/ui/overlay-screen";
import { Spinner } from "../../../src/ui/spinner";
import { COLOR, SPACE } from "../../../src/ui/theme";
import { Text } from "../../../src/ui/text";
import { TextInput } from "../../../src/ui/text-input";
import { useShownEffect } from "../../../src/ui/use-shown-effect";
import { KEYBOARD_SCROLL } from "../../../src/ui/keyboard-scroll";

const SEARCH_DELAY_MS = 300;

// 팔로워 목록(2차 출시). 머리 줄 그 사람 이름, 「팔로워」 와 「팔로잉」 탭, 「이름 검색」 칸, 줄마다 이름 첫 글자 원,
// 이름, 「나를 팔로우해요. 팔로워 N명」, 「팔로우」 단추. 줄을 누르면 그 사람 프로필이고 내 줄은 마이다.
// 검색 칸은 0.3초 멈춘 뒤 서버에 묻는다. 탭을 바꾸면 검색 글자를 비운다.
export default function FollowListScreen() {
  const params = useLocalSearchParams<{ userId: string; kind?: string; name?: string }>();
  const router = useRouter();
  const toast = useAppToast();
  const [kind, setKind] = useState<FollowListKind>(
    params.kind === "following" ? "following" : "followers",
  );
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<FollowRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const busy = useRef(new Set<string>());
  const asked = useRef(0);
  /** 지금 보이는 줄의 탭과 검색 글자. 아직 받은 줄이 없으면 null */
  const shownKey = useRef<string | null>(null);

  const fetchRows = useCallback(
    async (nextKind: FollowListKind, text: string) => {
      const ticket = ++asked.current;
      const loaded = await loadFollowList(params.userId, nextKind, text);
      if (ticket !== asked.current) return;
      const key = `${nextKind} ${text}`;
      // 같은 목록의 다시 읽기가 실패하면 보던 줄을 그대로 둔다.
      if (!loaded && shownKey.current === key) return;
      shownKey.current = loaded ? key : null;
      setFailed(loaded === null);
      setRows(loaded ?? []);
    },
    [params.userId],
  );

  // 검색 글자는 아래 effect 가 묻는다. 화면에 다시 들어오면 지금 글자로 다시 읽는다.
  const typed = useRef(query);
  typed.current = query;
  useShownEffect(
    useCallback(() => {
      void fetchRows(kind, typed.current);
    }, [fetchRows, kind]),
  );

  useEffect(() => {
    const timer = setTimeout(() => void fetchRows(kind, query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, kind, fetchRows]);

  const retry = () => {
    setRows(null);
    void fetchRows(kind, query);
  };

  const pickTab = (next: FollowListKind) => {
    if (next === kind) return;
    setKind(next);
    setQuery("");
    setRows(null);
  };

  const pressFollow = async (row: FollowRow) => {
    if (busy.current.has(row.userId)) return;
    busy.current.add(row.userId);
    const next = toggleFollow({ following: row.following, followerCount: row.followerCount });
    const patch = (value: Pick<FollowRow, "following" | "followerCount">) =>
      setRows((current) =>
        current?.map((item) => (item.userId === row.userId ? { ...item, ...value } : item)) ?? null,
      );
    patch(next);
    const ok = await setFollowing(row.userId, next.following);
    busy.current.delete(row.userId);
    if (!ok) {
      patch({ following: row.following, followerCount: row.followerCount });
      toast.show(FOLLOW_FAILED);
    }
  };

  const openRow = (row: FollowRow) => {
    if (row.isMe) {
      if (router.canDismiss()) router.dismissAll();
      router.navigate("/my");
      return;
    }
    router.push({ pathname: "/user/[userId]", params: { userId: row.userId } });
  };

  return (
    <View style={styles.screen}>
      <OverlayHeader
        title={params.name || undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
      />
      <View role="tablist" style={styles.tabs}>
        {(
          [
            ["followers", "팔로워"],
            ["following", "팔로잉"],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            role="tab"
            aria-selected={kind === key}
            onPress={() => pickTab(key)}
            style={[styles.tab, kind === key && styles.tabOn]}
          >
            <Text style={[styles.tabLabel, kind === key && styles.tabLabelOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.search}>
        <SearchIcon color={COLOR.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="이름 검색"
          placeholderTextColor={COLOR.muted}
          aria-label="이름 검색"
          style={styles.searchInput}
        />
      </View>
      {rows === null ? (
        <Spinner aria-label="목록을 불러오는 중" color={COLOR.ink} style={styles.loading} />
      ) : failed ? (
        <LoadFailed message="목록을 불러오지 못했어요" onRetry={retry} />
      ) : rows.length === 0 ? (
        <Text style={styles.empty}>{emptyFollowText(kind, query.trim() !== "")}</Text>
      ) : (
        <ScrollView
          role="list"
          aria-label={kind === "followers" ? "팔로워" : "팔로잉"}
          {...KEYBOARD_SCROLL}
          automaticallyAdjustKeyboardInsets
        >
          {rows.map((row) => (
            <View key={row.userId} role="listitem" style={styles.row}>
              <Pressable
                role="button"
                aria-label={`${row.name} 프로필 보기`}
                onPress={() => openRow(row)}
                style={styles.rowMain}
              >
                <InitialAvatar name={row.name} size={44} />
                <View style={styles.rowText}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {row.name}
                  </Text>
                  <Text style={styles.rowLine} numberOfLines={1}>
                    {followRowLine(row)}
                  </Text>
                </View>
              </Pressable>
              {row.isMe ? null : (
                <FollowButton
                  following={row.following}
                  variant="outline"
                  name={row.name}
                  onPress={() => void pressFollow(row)}
                />
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLOR.canvas },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: COLOR.line },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12 },
  tabOn: { borderBottomWidth: 2, borderBottomColor: COLOR.ink, marginBottom: -1 },
  tabLabel: { fontSize: 15, fontWeight: "600", color: COLOR.muted },
  tabLabelOn: { color: COLOR.ink, fontWeight: "700" },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    margin: SPACE.gutter,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 10,
    backgroundColor: COLOR.neutral,
  },
  searchInput: { flex: 1, fontSize: 15, color: COLOR.ink },
  loading: { marginTop: 24 },
  empty: { marginHorizontal: SPACE.gutter, marginTop: 12, fontSize: 13, color: COLOR.sub },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: SPACE.gutter, paddingVertical: 8 },
  rowMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowName: { fontSize: 15, fontWeight: "700", color: COLOR.ink },
  rowLine: { fontSize: 13, color: COLOR.sub },
});
