import {
  featuredLimitMessage,
  featuredPickerGuide,
  NOT_IN_LOOKBOOK_MESSAGE,
  PRIVATE_LOOK_MESSAGE,
  toggleFeaturedPick,
} from "@nuno/lookbook";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { ToastAction } from "./app-toast";
import { CHERRY } from "./garment-card";
import { OverlaySheet } from "./overlay-sheet";
import { COLOR, SPACE } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/** 「대표 룩 고르기」 칸 하나. 같은 결과는 한 장만 보인다 */
export interface FeaturedCandidate {
  resultId: string;
  /** 「공개하기」 에 넘길 룩 줄 */
  lookId: string;
  imageUrl: string;
  /** 어느 룩북에서든 남에게 보인다 */
  isPublic: boolean;
  /** 룩북에 든 적이 있다. 없으면 「공개하기」 를 줄 수 없다 */
  inLookbook: boolean;
}

/**
 * 「대표 룩 고르기」 시트. 누른 순서대로 체리색 테두리와 번호가 붙고, 다시 누르면 빠진다.
 * 비공개 룩은 「비공개」 배지가 있고 누르면 「공개하기」 알림이다. 고른 상태는 「선택 완료」 전까지 시트에만 둔다.
 */
export function FeaturedLookPickerSheet({
  visible,
  candidates,
  initial,
  max,
  busy,
  onNotice,
  onPublish,
  onDone,
  onClose,
}: {
  visible: boolean;
  candidates: readonly FeaturedCandidate[];
  initial: readonly string[];
  max: number;
  busy: boolean;
  onNotice: (message: string, actions?: ToastAction[]) => void;
  /** 「공개하기」. 공개했으면 참이다. 알림은 부르는 쪽이 띄운다 */
  onPublish: (candidate: FeaturedCandidate, willPick: boolean) => Promise<boolean>;
  onDone: (resultIds: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [published, setPublished] = useState<string[]>([]);
  const initialKey = initial.join(",");
  useEffect(() => {
    if (!visible) return;
    setPicked(initialKey ? initialKey.split(",") : []);
    setPublished([]);
  }, [visible, initialKey]);

  const isPublic = (candidate: FeaturedCandidate) =>
    candidate.isPublic || published.includes(candidate.resultId);

  const press = (candidate: FeaturedCandidate) => {
    const next = toggleFeaturedPick(picked, candidate.resultId, isPublic(candidate), max);
    if (next.kind === "limit") {
      onNotice(featuredLimitMessage(max));
      return;
    }
    if (next.kind === "private") {
      if (!candidate.inLookbook) {
        onNotice(NOT_IN_LOOKBOOK_MESSAGE);
        return;
      }
      onNotice(PRIVATE_LOOK_MESSAGE, [
        {
          label: "공개하기",
          onPress: () => {
            const willPick = picked.length < max;
            void onPublish(candidate, willPick).then((ok) => {
              if (!ok) return;
              setPublished((now) => [...now, candidate.resultId]);
              if (willPick) setPicked((now) => (now.includes(candidate.resultId) ? now : [...now, candidate.resultId]));
            });
          },
        },
      ]);
      return;
    }
    setPicked(next.picked);
  };

  return (
    <OverlaySheet visible={visible} title="대표 룩 고르기" onClose={onClose} maxHeight="90%">
      <Text style={styles.guide}>{featuredPickerGuide(picked.length, max)}</Text>
      <ScrollView style={styles.grid} contentContainerStyle={styles.gridBody}>
        {candidates.map((candidate, index) => {
          const order = picked.indexOf(candidate.resultId);
          const open = isPublic(candidate);
          return (
            <Pressable
              key={candidate.resultId}
              role="checkbox"
              aria-checked={order >= 0}
              aria-label={`룩 ${index + 1}${open ? "" : ", 비공개"}${order >= 0 ? `, ${order + 1}번째` : ""}`}
              onPress={() => press(candidate)}
              style={[styles.cell, order >= 0 && styles.cellOn]}
            >
              <ServerPhoto uri={candidate.imageUrl} resizeMode="contain" style={styles.fill} />
              {open ? null : (
                <View style={styles.privateBadge}>
                  <Text style={styles.privateLabel}>비공개</Text>
                </View>
              )}
              {order >= 0 ? (
                <View style={styles.order}>
                  <Text style={styles.orderLabel}>{order + 1}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
      <Pressable
        role="button"
        disabled={busy}
        aria-disabled={busy}
        onPress={() => onDone(picked)}
        style={styles.done}
      >
        <Text style={styles.doneLabel}>선택 완료</Text>
      </Pressable>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  guide: { marginTop: -8, fontSize: 13, lineHeight: 18, color: COLOR.sub },
  grid: { maxHeight: 360 },
  gridBody: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: {
    width: "32%",
    aspectRatio: 3 / 4,
    borderRadius: 10,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: COLOR.stage,
  },
  cellOn: { borderColor: CHERRY },
  fill: { width: "100%", height: "100%" },
  privateBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: "rgba(21,19,20,0.7)",
  },
  privateLabel: { color: "#fff", fontSize: 11, fontWeight: "700" },
  order: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: CHERRY,
  },
  orderLabel: { color: "#fff", fontSize: 13, fontWeight: "800" },
  done: {
    height: 52,
    marginTop: SPACE.s4,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLOR.ink,
  },
  doneLabel: { color: "#fff", fontSize: 16, fontWeight: "700" },
});
