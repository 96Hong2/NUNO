import {
  notificationTarget,
  notificationText,
  notificationTimeLabel,
  NOTIFICATIONS_EMPTY,
  type LookNotification,
} from "@nuno/generation";
import {
  NOTIFICATION_CHIPS,
  socialNotificationTarget,
  type SocialNotificationKind,
} from "@nuno/social";
import { useRouter } from "expo-router";
import { useCallback, useState, type ReactElement } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
} from "react-native";
import {
  filterNotificationEntries,
  loadNotificationScreen,
  markRead,
  notificationNow,
  type NotificationEntry,
  type NotificationScreenLoad,
} from "../src/composition/notifications";
import { lastReadFeedOn } from "../src/composition/feed";
import { useAppToast } from "../src/ui/app-toast";
import { NotificationChipRow, NotificationRowV2 } from "../src/ui/notification-list-v2";
import { OverlayHeader } from "../src/ui/overlay-screen";
import { Spinner } from "../src/ui/spinner";
import { Text } from "../src/ui/text";
import { usePullRefresh } from "../src/ui/use-pull-refresh";
import { useShownEffect } from "../src/ui/use-shown-effect";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#EDECEA";
const DOT = "#E5484D";

type Screen = { version: "loading" } | NotificationScreenLoad;

// 알림 목록. 홈 종 버튼으로 연다. 완성 룩 완료와 돌려받은 실패를 끝난 시각 최근 순으로 보인다.
// 1차: 읽지 않은 줄 앞에 점을 달고, 머리 오른쪽 「모두 읽음」 으로 모두 읽음 처리한다.
// 2차(피드가 열린 출시 범위): 소셜 알림을 합치고 칩 줄, 얼굴 원, 오른쪽 안 읽음 점으로 그린다.
export default function NotificationsScreen() {
  const router = useRouter();
  const toast = useAppToast();
  const [screen, setScreen] = useState<Screen>({ version: "loading" });
  const [chip, setChip] = useState<SocialNotificationKind | null>(null);

  const reload = useCallback(() => {
    const failed: NotificationScreenLoad = { version: "first", load: { kind: "failed" } };
    return loadNotificationScreen()
      .catch(() => failed)
      .then((next) => {
        // 다시 읽기가 실패하면 보던 목록을 그대로 둔다.
        setScreen((now) =>
          next.load.kind === "failed" && now.version !== "loading" && now.load.kind === "ready" ? now : next,
        );
        return next.load.kind !== "failed";
      });
  }, []);
  useShownEffect(useCallback(() => void reload(), [reload]));
  const refreshControl = usePullRefresh(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace("/home"));

  const readLocally = (ids: readonly string[]) =>
    setScreen((current) =>
      current.version !== "loading" && current.load.kind === "ready"
        ? ({
            ...current,
            load: { ...current.load, readIds: new Set([...current.load.readIds, ...ids]) },
          } as NotificationScreenLoad)
        : current,
    );

  // 읽는 동안에도 피드가 열렸으면 2차 머리줄과 칩 줄을 먼저 그린다. 제목이 가운데에서 왼쪽으로 옮겨 가지 않게 한다.
  if (screen.version === "second" || (screen.version === "loading" && lastReadFeedOn() === true)) {
    return (
      <SecondNotifications
        load={screen.version === "loading" ? { kind: "loading" } : screen.load}
        chip={chip}
        onChip={setChip}
        onBack={back}
        onRetry={() => void reload()}
        refreshControl={refreshControl}
        readLocally={readLocally}
      />
    );
  }
  const load = screen.version === "loading" ? ({ kind: "loading" } as const) : screen.load;

  const readAll = async () => {
    if (load.kind !== "ready") return;
    // 기기에 적은 뒤 점을 지운다. 먼저 지우면 적지 못했을 때도 읽은 것으로 보인다.
    if (await markRead(load.notifications))
      readLocally(load.notifications.map((notification) => notification.id));
    else toast.show("읽음 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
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
      <OverlayHeader
        title="알림"
        onBack={back}
        right={
          load.kind === "ready" && load.notifications.length > 0 ? (
            <Pressable
              role="button"
              disabled={!unread}
              onPress={() => void readAll()}
              style={styles.readAllButton}
            >
              <Text style={[styles.readAll, !unread && styles.readAllDone]}>모두 읽음</Text>
            </Pressable>
          ) : null
        }
      />
      <ScrollView refreshControl={refreshControl} contentContainerStyle={styles.body}>
        {load.kind === "loading" ? <Spinner aria-label="알림을 불러오는 중" color={INK} /> : null}
        {load.kind === "failed" ? (
          <View style={styles.missing}>
            <Text style={styles.missingText}>알림을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={() => void reload()} style={styles.retry}>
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

type SecondLoad =
  { kind: "loading" } | Extract<NotificationScreenLoad, { version: "second" }>["load"];

/** 2차 알림 목록. 칩 줄과 「모두 읽음」 은 「알림 목록」 영역 밖, 줄은 얼굴 원과 오른쪽 안 읽음 점이다 */
function SecondNotifications(props: {
  load: SecondLoad;
  chip: SocialNotificationKind | null;
  onChip: (chip: SocialNotificationKind | null) => void;
  onBack: () => void;
  onRetry: () => void;
  refreshControl: ReactElement<RefreshControlProps>;
  readLocally: (ids: readonly string[]) => void;
}) {
  const router = useRouter();
  const toast = useAppToast();
  const { load, chip } = props;
  const entries = load.kind === "ready" ? load.entries : [];
  const shown = filterNotificationEntries(entries, chip);
  const unread = load.kind === "ready" && entries.some((entry) => !load.readIds.has(entry.id));
  const now = notificationNow();
  const readRecord = (entry: NotificationEntry) => ({ id: entry.id, finishedAt: entry.at });

  const readAll = async () => {
    if (load.kind !== "ready") return;
    // 1차 목록과 같이 기기에 적은 뒤 점을 지운다.
    if (await markRead(entries.map(readRecord))) props.readLocally(entries.map((entry) => entry.id));
    else toast.show("읽음 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  };

  const open = (entry: NotificationEntry) => {
    props.readLocally([entry.id]);
    void markRead([readRecord(entry)]);
    if (entry.social) {
      const target = socialNotificationTarget(entry.social);
      if (target.kind === "profile") {
        router.push({ pathname: "/user/[userId]", params: { userId: target.userId } });
      } else router.push({ pathname: "/post/[postId]", params: { postId: target.postId } });
      return;
    }
    if (!entry.look) return;
    const target = notificationTarget(entry.look);
    if (target.kind === "gold") router.push("/gold");
    else if (target.kind === "job") {
      router.push({ pathname: "/generate/[jobId]", params: { jobId: target.jobId } });
    } else toast.show(target.message);
  };

  return (
    <View style={styles.screen}>
      <OverlayHeader title="알림" titleAlign="left" onBack={props.onBack} />
      <NotificationChipRow
        chips={NOTIFICATION_CHIPS}
        selected={chip}
        onSelect={props.onChip}
        canReadAll={unread}
        onReadAll={() => void readAll()}
      />
      <ScrollView refreshControl={props.refreshControl} contentContainerStyle={styles.bodyV2}>
        {load.kind === "loading" ? (
          <Spinner aria-label="알림을 불러오는 중" color={INK} style={styles.loadingV2} />
        ) : null}
        {load.kind === "ready" && load.partial ? (
          <View role="alert" style={styles.partial}>
            <Text style={styles.partialText}>일부 알림을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={props.onRetry} style={styles.partialRetry}>
              <Text style={styles.retryLabel}>다시 시도</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "failed" ? (
          <View style={[styles.missing, styles.missingV2]}>
            <Text style={styles.missingText}>알림을 불러오지 못했어요</Text>
            <Pressable role="button" onPress={props.onRetry} style={styles.retry}>
              <Text style={styles.retryLabel}>다시 불러오기</Text>
            </Pressable>
          </View>
        ) : null}
        {load.kind === "signedOut" || (load.kind === "ready" && shown.length === 0) ? (
          <Text style={styles.emptyV2}>{NOTIFICATIONS_EMPTY}</Text>
        ) : null}
        {load.kind === "ready" && shown.length > 0 ? (
          <View aria-label="알림 목록">
            {shown.map((entry) => (
              <NotificationRowV2
                key={entry.id}
                text={entry.text}
                time={notificationTimeLabel(entry.at, now)}
                avatarName={entry.avatarName}
                unread={!load.readIds.has(entry.id)}
                onPress={() => open(entry)}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#fff" },
  readAllButton: { height: 44, justifyContent: "center", paddingHorizontal: 12 },
  readAll: { fontSize: 14, fontWeight: "600", color: INK },
  readAllDone: { color: "#B5B2AC" },
  body: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 40, gap: 10 },
  bodyV2: { paddingBottom: 28 },
  emptyV2: { marginVertical: 48, marginHorizontal: 16, fontSize: 14, color: SUB, textAlign: "center" },
  loadingV2: { marginVertical: 48 },
  missingV2: { marginHorizontal: 16, marginTop: 12 },
  partial: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: "#F7F6F4",
  },
  partialText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: INK },
  partialRetry: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: "#ECEAE6" },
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
