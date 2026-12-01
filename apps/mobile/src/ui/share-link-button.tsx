import { shareButtonState } from "@nuno/share";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { canCreateShareLinks, shareNoticeSeen } from "../composition/share";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

/**
 * 「공유 링크 만들기」 진입 버튼. 완성 룩 결과 화면과 룩북 크게 보기가 쓴다.
 * 이 기기에서 처음 누르면 공유 전 안내를 먼저 열고, 그다음부터는 「공유 링크 만들기」 화면을 바로 연다.
 * lookId 가 null 이면 아직 저장하지 않은 룩이다.
 */
export function ShareLinkButton({
  lookId,
  variant = "line",
}: {
  lookId: string | null;
  /** line 은 흰 바탕 테두리 버튼, chip 은 룩북 actions 줄의 회색 알약 */
  variant?: "line" | "chip";
}) {
  const router = useRouter();
  // 스위치를 읽기 전에는 누를 수 없게 둔다. 화면에 돌아올 때마다 다시 읽는다.
  const [switchOn, setSwitchOn] = useState<boolean | null>(null);
  const [opening, setOpening] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void canCreateShareLinks().then((on) => alive && setSwitchOn(on));
      return () => {
        alive = false;
      };
    }, []),
  );

  // 스위치를 읽는 동안에는 켜진 것으로 보고 글을 고르되, 버튼은 누를 수 없게 둔다.
  const state = shareButtonState(lookId !== null, switchOn ?? true);
  const enabled = switchOn !== null && state.enabled && !opening;
  const note = state.note;

  const open = async () => {
    if (!lookId || opening) return;
    setOpening(true);
    try {
      if (await shareNoticeSeen()) {
        router.push({ pathname: "/share/[lookId]", params: { lookId } });
      } else {
        router.push({ pathname: "/share/notice", params: { look: lookId } });
      }
    } finally {
      setOpening(false);
    }
  };

  const chip = variant === "chip";
  return (
    <View style={chip ? styles.chipWrap : styles.lineWrap}>
      <Pressable
        role="button"
        disabled={!enabled}
        aria-disabled={!enabled}
        onPress={() => void open()}
        style={[chip ? styles.chip : styles.line, !enabled && styles.off]}
      >
        <Text style={chip ? styles.chipLabel : styles.lineLabel}>공유 링크 만들기</Text>
      </Pressable>
      {note ? <Text style={[styles.note, chip && styles.noteLeft]}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lineWrap: { gap: 6 },
  chipWrap: { gap: 6, alignItems: "flex-start" },
  line: {
    alignItems: "center",
    justifyContent: "center",
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: "#fff",
  },
  lineLabel: { color: INK, fontSize: 15, fontWeight: "600" },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: "#F6F5F3",
  },
  chipLabel: { fontSize: 14, fontWeight: "600", color: INK },
  off: { opacity: 0.4 },
  note: { fontSize: 12, color: SUB, textAlign: "center" },
  noteLeft: { textAlign: "left" },
});
