import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { loadBlocks, UNNAMED_USER, unblockUser, type BlockedUser } from "../src/composition/safety";
import { useAppToast } from "../src/ui/app-toast";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";

type Load = { kind: "loading" } | { kind: "ready"; blocks: BlockedUser[] } | { kind: "failed" };

// 「설정」 의 「차단 목록」. 줄마다 「차단 해제」 가 있다. 차단은 공유 받는 화면에서 만든다(T9).
export default function BlocksScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(() => {
    void loadBlocks().then((blocks) =>
      setLoad(blocks ? { kind: "ready", blocks } : { kind: "failed" }),
    );
  }, []);
  useFocusEffect(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

  const unblock = async (user: BlockedUser) => {
    if (busy) return;
    setBusy(user.userId);
    const done = await unblockUser(user.userId);
    setBusy(null);
    if (!done) {
      toast.show("차단을 해제하지 못했어요. 잠시 후 다시 시도해 주세요");
      return;
    }
    setLoad((current) =>
      current.kind === "ready"
        ? { kind: "ready", blocks: current.blocks.filter((row) => row.userId !== user.userId) }
        : current,
    );
    toast.show("차단을 해제했어요");
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          차단 목록
        </Text>
        <View style={styles.side} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {load.kind === "loading" ? (
          <ActivityIndicator aria-label="차단 목록을 불러오는 중" color={INK} />
        ) : null}
        {load.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>차단 목록을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={reload} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "ready" && load.blocks.length === 0 ? (
          <Text style={styles.empty}>차단한 사람이 없어요</Text>
        ) : null}
        {load.kind === "ready" && load.blocks.length > 0 ? (
          <View style={styles.card}>
            {load.blocks.map((user, index) => {
              const name = user.name ?? UNNAMED_USER;
              return (
                <View
                  key={user.userId}
                  aria-label={name}
                  style={StyleSheet.flatten([styles.row, index > 0 && styles.divider])}
                >
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Pressable
                    role="button"
                    aria-label={`${name} 차단 해제`}
                    disabled={busy !== null}
                    onPress={() => void unblock(user)}
                    style={StyleSheet.flatten([
                      styles.unblock,
                      busy === user.userId && styles.busy,
                    ])}
                  >
                    <Text style={styles.unblockLabel}>차단 해제</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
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
  body: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40, gap: 10 },
  card: { paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: LINE },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 14, gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: LINE },
  name: { flex: 1, fontSize: 16, fontWeight: "600", color: INK },
  unblock: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D9D6D0",
  },
  unblockLabel: { fontSize: 14, fontWeight: "600", color: INK },
  busy: { opacity: 0.5 },
  empty: { fontSize: 15, color: SUB, textAlign: "center", marginTop: 40 },
  missing: { gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: LINE },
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
