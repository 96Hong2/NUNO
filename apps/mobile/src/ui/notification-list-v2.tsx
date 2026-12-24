import { Pressable, StyleSheet, View } from "react-native";
import { CHERRY } from "./garment-card";
import { pressedState } from "./pressed-state";
import { COLOR } from "./theme";
import { Text } from "./text";

const AVATAR = 42;

export interface NotificationChip<K extends string> {
  kind: K;
  label: string;
}

/**
 * 2차 알림 목록의 칩 줄. 칩을 다시 누르면 풀린다. 오른쪽 끝 「모두 읽음」 은 읽지 않은 알림이 없으면 눌리지 않는다.
 * 「알림 목록」 영역 밖에 둔다.
 */
export function NotificationChipRow<K extends string>(props: {
  chips: readonly NotificationChip<K>[];
  selected: K | null;
  onSelect: (kind: K | null) => void;
  canReadAll: boolean;
  onReadAll: () => void;
}) {
  return (
    <View style={styles.chipRow}>
      {props.chips.map((chip) => {
        const on = props.selected === chip.kind;
        return (
          <Pressable
            key={chip.kind}
            role="button"
            {...pressedState(on)}
            onPress={() => props.onSelect(on ? null : chip.kind)}
            style={StyleSheet.flatten([styles.chip, on && styles.chipOn])}
          >
            <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{chip.label}</Text>
          </Pressable>
        );
      })}
      <Pressable
        role="button"
        disabled={!props.canReadAll}
        onPress={props.onReadAll}
        style={styles.readAll}
      >
        <Text style={styles.readAllLabel}>모두 읽음</Text>
      </Pressable>
    </View>
  );
}

/** 알림 한 줄. 왼쪽 얼굴 원(이름 첫 글자, 이름이 없으면 빈 원), 가운데 글과 시각, 오른쪽 안 읽음 점 */
export function NotificationRowV2(props: {
  text: string;
  time: string;
  avatarName: string | null;
  unread: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      role="button"
      aria-label={`${props.unread ? "읽지 않은 알림, " : ""}${props.text}, ${props.time}`}
      onPress={props.onPress}
      style={styles.row}
    >
      {props.avatarName ? (
        <View aria-hidden style={styles.avatar}>
          <Text style={styles.avatarInitial}>{[...props.avatarName.trim()][0] ?? "?"}</Text>
        </View>
      ) : (
        <View aria-hidden testID="notification-blank-avatar" style={styles.avatar} />
      )}
      <View style={styles.rowText}>
        <Text style={styles.message}>{props.text}</Text>
        <Text style={styles.time}>{props.time}</Text>
      </View>
      {props.unread ? <View testID="unread-dot" style={styles.dot} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 4,
    paddingBottom: 4,
    paddingLeft: 16,
    paddingRight: 12,
  },
  chip: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 8,
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
  },
  chipOn: { backgroundColor: COLOR.ink },
  chipLabel: { fontSize: 13, fontWeight: "600", color: COLOR.ink },
  chipLabelOn: { color: "#fff" },
  readAll: { marginLeft: "auto", height: 34, justifyContent: "center" },
  readAllLabel: { fontSize: 13, color: COLOR.sub },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLOR.line,
  },
  avatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLOR.neutral,
  },
  avatarInitial: { fontSize: 15, fontWeight: "800", color: COLOR.ink },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  message: { fontSize: 14, lineHeight: 20, color: COLOR.ink },
  time: { fontSize: 12, color: COLOR.sub },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: CHERRY },
});
