import {
  EMPTY_USERS,
  EXPLORE_LOAD_FAILED,
  EXPLORE_QUERY_MAX,
  PICK_MY_TAGS,
  SIMILAR_CHIP,
  SIMILAR_NEEDS_TAGS,
  USER_QUERY_PLACEHOLDER,
} from "@nuno/feed";
import { FOLLOW_FAILED, isMatchedTag, orderStyleChips, toggleFollow } from "@nuno/social";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { EXPLORE_STYLE_TAGS, findUsers, type UserFindRow as Row } from "../composition/explore";
import { setFollowing } from "../composition/social";
import { useAppToast } from "./app-toast";
import { SearchIcon } from "./line-icon";
import { LIST_LOADING, LoadFailed, LoadingMark } from "./load-failed";
import { COLOR } from "./theme";
import { UserFindRow } from "./user-find-row";
import { Text } from "./text";
import { TextInput } from "./text-input";

/** 켠 칩: 「내 해시태그와 비슷한 사람」 이나 해시태그 하나. 칩은 하나만 켜진다 */
export type UserChip = { kind: "similar" } | { kind: "tag"; tag: string } | null;

const DEBOUNCE_MS = 300;

/**
 * 탐색 「유저」: 검색 칸 「유저 이름이나 #해시태그」, 칩 줄(「내 해시태그와 비슷한 사람」, 구분선, 내 해시태그를 앞에 둔 해시태그),
 * 유저 찾기 줄. 검색 칸 글과 켠 칩이 함께 걸린다. 비슷한 사람의 기준은 기기 「내 해시태그」(myTags)다.
 */
export function ExploreUsers({
  refresh,
  onRead,
  chip,
  onChip,
  myTags,
  onPickTags,
  onOpen,
  onPost,
}: {
  refresh: number;
  /** 다시 읽기가 끝나면 부른다. 읽지 못했으면 false 다 */
  onRead: (done: boolean) => void;
  chip: UserChip;
  onChip: (chip: UserChip) => void;
  myTags: readonly string[];
  onPickTags: () => void;
  onOpen: (userId: string) => void;
  onPost: (postId: string) => void;
}) {
  const toast = useAppToast();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const ticket = useRef(0);
  /** 지금 보이는 줄을 받을 때의 검색 글과 칩. 아직 받은 줄이 없으면 null */
  const shownKey = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const needsTags = chip?.kind === "similar" && myTags.length === 0;

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const tagsKey = myTags.join(",");
  useEffect(() => {
    const mine = ++ticket.current;
    if (needsTags) {
      shownKey.current = null;
      setRows([]);
      onRead(true);
      return;
    }
    const key = JSON.stringify([query, chip, tagsKey]);
    void findUsers({
      query,
      tag: chip?.kind === "tag" ? chip.tag : null,
      similar: chip?.kind === "similar" ? myTags : null,
    }).then((found) => {
      if (mine !== ticket.current) return;
      setFailed(found === null);
      onRead(found !== null);
      // 같은 조건으로 다시 읽기가 실패하면 보던 줄을 그대로 둔다.
      if (!found && shownKey.current === key) return;
      shownKey.current = found ? key : null;
      setRows(found?.users ?? []);
    });
    // myTags 는 글자 열쇠로 본다.
  }, [refresh, query, chip, tagsKey, needsTags, attempt]);

  const retry = () => {
    shownKey.current = null;
    setRows(null);
    setAttempt((now) => now + 1);
  };

  const follow = async (row: Row) => {
    if (busy.has(row.userId)) return;
    setBusy((now) => new Set(now).add(row.userId));
    const next = toggleFollow({ following: row.following, followerCount: row.followerCount });
    const patch = (state: { following: boolean; followerCount: number }) =>
      setRows((now) => now?.map((item) => (item.userId === row.userId ? { ...item, ...state } : item)) ?? null);
    patch(next);
    if (!(await setFollowing(row.userId, next.following))) {
      patch({ following: row.following, followerCount: row.followerCount });
      toast.show(FOLLOW_FAILED);
    }
    setBusy((now) => new Set([...now].filter((id) => id !== row.userId)));
  };

  const matched = (tag: string) =>
    isMatchedTag(tag, {
      chip: chip?.kind === "tag" ? chip.tag : null,
      query,
      similarTo: chip?.kind === "similar" ? myTags : [],
    });

  const chips = orderStyleChips(EXPLORE_STYLE_TAGS, myTags);

  return (
    <View testID="explore-users">
      <View style={styles.field}>
        <SearchIcon color={COLOR.sub} />
        <TextInput
          aria-label="유저 찾기"
          value={text}
          onChangeText={setText}
          placeholder={USER_QUERY_PLACEHOLDER}
          placeholderTextColor="#A8A59F"
          maxLength={EXPLORE_QUERY_MAX}
          returnKeyType="search"
          style={styles.input}
        />
        {text.length > 0 ? (
          <Pressable role="button" aria-label="지우기" hitSlop={6} onPress={() => setText("")} style={styles.clear}>
            <Text style={styles.clearLabel}>지우기</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label={SIMILAR_CHIP} on={chip?.kind === "similar"} onPress={() => onChip(chip?.kind === "similar" ? null : { kind: "similar" })} />
        <View style={styles.divider} />
        {chips.map((tag) => {
          const on = chip?.kind === "tag" && chip.tag === tag;
          return <Chip key={tag} label={`#${tag}`} on={on} onPress={() => onChip(on ? null : { kind: "tag", tag })} />;
        })}
      </ScrollView>
      {needsTags ? (
        <View style={styles.prompt}>
          <Text style={styles.promptText}>{SIMILAR_NEEDS_TAGS}</Text>
          <Pressable role="button" onPress={onPickTags} style={styles.promptButton}>
            <Text style={styles.promptButtonLabel}>{PICK_MY_TAGS}</Text>
          </Pressable>
        </View>
      ) : rows === null ? (
        <LoadingMark label={LIST_LOADING} />
      ) : rows.length === 0 && failed ? (
        <LoadFailed message={EXPLORE_LOAD_FAILED} onRetry={retry} />
      ) : rows.length === 0 ? (
        <Text style={styles.empty}>{EMPTY_USERS}</Text>
      ) : (
        <View style={styles.list}>
          {rows.map((row) => (
            <UserFindRow
              key={row.userId}
              row={row}
              similar={chip?.kind === "similar"}
              matched={matched}
              busy={busy.has(row.userId)}
              onOpen={() => onOpen(row.userId)}
              onPost={onPost}
              onFollow={() => void follow(row)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      role="radio"
      aria-checked={on}
      aria-label={label}
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: {
    height: 40,
    marginHorizontal: 16,
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLOR.neutral,
  },
  input: { flex: 1, minWidth: 0, height: 40, fontSize: 14, color: COLOR.ink },
  clear: { height: 32, paddingHorizontal: 6, justifyContent: "center" },
  clearLabel: { fontSize: 13, fontWeight: "600", color: COLOR.sub },
  chips: { alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  divider: { width: 1, height: 18, backgroundColor: COLOR.line },
  chip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
    borderWidth: 1,
    borderColor: COLOR.neutral,
  },
  chipOn: { backgroundColor: COLOR.ink, borderColor: COLOR.ink },
  chipLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
  chipLabelOn: { color: "#fff" },
  list: { paddingBottom: 8 },
  empty: { marginTop: 32, textAlign: "center", fontSize: 14, color: COLOR.sub },
  prompt: { alignItems: "center", gap: 14, marginTop: 32, paddingHorizontal: 24 },
  promptText: { textAlign: "center", fontSize: 14, lineHeight: 21, color: COLOR.sub },
  promptButton: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.ink,
  },
  promptButtonLabel: { fontSize: 14, fontWeight: "700", color: "#fff" },
});
