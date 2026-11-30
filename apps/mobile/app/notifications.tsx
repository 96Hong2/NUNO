import {
  notificationTarget,
  notificationText,
  notificationTimeLabel,
  NOTIFICATIONS_EMPTY,
  type LookNotification,
} from "@nuno/generation";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  loadNotifications,
  markRead,
  notificationNow,
  type NotificationsLoad,
} from "../src/composition/notifications";
import { useAppToast } from "../src/ui/app-toast";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";
const DOT = "#E5484D";

type Load = { kind: "loading" } | NotificationsLoad;

// 알림 목록. 홈 종 버튼으로 연다. 완성 룩 완료와 돌려받은 실패를 끝난 시각 최근 순으로 보인다.
// 읽지 않은 줄 앞에 점을 달고, 머리 오른쪽 「모두 읽음」 으로 모두 읽음 처리한다.
export default function NotificationsScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  const reload = useCallback(() => {
    void loadNotifications().then(setLoad, () => setLoad({ kind: "failed" }));
  }, []);
  useFocusEffect(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/home"));

  const readLocally = (ids: readonly string[]) =>
    setLoad((current) =>
      current.kind === "ready"
        ? { ...current, readIds: new Set([...current.readIds, ...ids]) }
        : current,
    );

  const readAll = async () => {
    if (load.kind !== "ready") return;
    const ids = load.notifications.map((notification) => notification.id);
    readLocally(ids);
    if (!(await markRead(load.notifications)))
      toast.show("읽음 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  };

  const open = (notification: LookNotification) => {
    readLocally([notification.id]);
    void markRead([notification]);
    const target = notificationTarget(notification);
    if (target.kind === "gold") router.push("/gold");
    else if (target.kind === "job") {
      router.push({ pathname: "/generate/[jobId]", params: { jobId: target.jobId } });
    } else toast.show(target.message);
  };

  const unread =
    load.kind === "ready" && load.notifications.some((row) => !load.readIds.has(row.id));
  const now = notificationNow();

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Pressable role="button" aria-label="뒤로" hitSlop={12} onPress={back} style={styles.side}>
          <Text style={styles.backIcon}>‹</Text>
        </Pressable>
        <Text role="heading" aria-level={1} style={styles.headerTitle}>
          알림
        </Text>
        <View style={[styles.side, styles.sideRight]}>
          {load.kind === "ready" && load.notifications.length > 0 ? (
            <Pressable role="button" hitSlop={8} disabled={!unread} onPress={() => void readAll()}>
              <Text style={[styles.readAll, !unread && styles.readAllDone]}>모두 읽음</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        {load.kind === "loading" ? (
          <ActivityIndicator aria-label="알림을 불러오는 중" color={INK} />
        ) : null}
        {load.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>알림을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={reload} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "signedOut" || (load.kind === "ready" && load.notifications.length === 0) ? (
          <Text style={styles.empty}>{NOTIFICATIONS_EMPTY}</Text>
        ) : null}
        {load.kind === "ready" && load.notifications.length > 0 ? (
          <View aria-label="알림 목록" style={styles.list}>
            {load.notifications.map((notification, index) => {
              const isUnread = !load.readIds.has(notification.id);
              const text = notificationText(notification);
              const time = notificationTimeLabel(notification.finishedAt, now);
              return (
                <Pressable
                  key={notification.id}
                  role="button"
                  aria-label={`${isUnread ? "읽지 않은 알림, " : ""}${text}, ${time}`}
                  onPress={() => open(notification)}
                  style={StyleSheet.flatten([styles.row, index > 0 && styles.divider])}
                >
                  <View
                    testID={isUnread ? "unread-dot" : undefined}
                    style={StyleSheet.flatten([styles.dot, isUnread && styles.dotOn])}
                  />
                  <View style={styles.rowText}>
                    <Text style={[styles.message, !isUnread && styles.messageRead]}>{text}</Text>
                    <Text style={styles.time}>{time}</Text>
                  </View>
                </Pressable>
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
  side: { width: 72, alignItems: "flex-start" },
  sideRight: { alignItems: "flex-end" },
  backIcon: { fontSize: 28, color: INK },
  headerTitle: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "700", color: INK },
  readAll: { fontSize: 14, fontWeight: "600", color: INK },
  readAllDone: { color: "#B5B2AC" },
  body: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 40, gap: 10 },
  list: { borderTopWidth: 1, borderTopColor: LINE },
  row: { flexDirection: "row", alignItems: "flex-start", paddingVertical: 16, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: LINE },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
  dotOn: { backgroundColor: DOT },
  rowText: { flex: 1, gap: 4 },
  message: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: INK },
  messageRead: { fontWeight: "400", color: SUB },
  time: { fontSize: 13, color: SUB },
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
