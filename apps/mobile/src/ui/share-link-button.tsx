import { shareButtonState, shareOutcomeMessage } from "@nuno/share";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { canCreateShareLinks, shareSavedLook } from "../composition/share";
import { useAppToast } from "./app-toast";
import { Text } from "./text";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";

/**
 * 「공유하기」 버튼. 완성 룩 결과 화면과 룩북 크게 보기가 쓴다.
 * 누르면 링크를 만들어 앱은 시스템 공유 시트를, 웹은 링크 복사를 연다.
 * lookId 가 null 이면 아직 저장하지 않은 룩이다. 그때는 save 로 먼저 저장하고, 저장하지 못하면 링크를 만들지 않는다.
 */
export function ShareLinkButton({
  lookId,
  save,
  busy = false,
  variant = "line",
  toastBottom,
}: {
  lookId: string | null;
  /** 저장하지 않은 룩을 저장하고 룩 ID 를 돌려준다. 저장 실패 알림은 save 가 띄운다 */
  save?: () => Promise<string | null>;
  /** 화면이 저장 중이면 true. 저장 중에는 save 가 null 을 돌려주므로 누를 수 없게 둔다 */
  busy?: boolean;
  /** line 은 흰 바탕 테두리 버튼, chip 은 룩북 actions 줄의 회색 알약 */
  variant?: "line" | "chip";
  /** 알림 띠를 띄울 아래 여백. 없으면 기본 자리다 */
  toastBottom?: number;
}) {
  const toast = useAppToast();
  const router = useRouter();
  // 스위치를 읽기 전에는 누를 수 없게 둔다. 화면에 돌아올 때마다 다시 읽는다.
  const [switchOn, setSwitchOn] = useState<boolean | null>(null);
  const [sharing, setSharing] = useState(false);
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
  const state = shareButtonState(switchOn ?? true);
  const enabled =
    switchOn !== null && state.enabled && !sharing && !busy && (lookId !== null || !!save);

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      const id = lookId ?? (save ? await save() : null);
      if (!id) return;
      const outcome = await shareSavedLook(id);
      const message = shareOutcomeMessage(outcome);
      if (message) {
        toast.show(
          message,
          undefined,
          toastBottom === undefined ? undefined : { bottom: toastBottom },
        );
      }
      // 서버가 세션을 받지 않으면 기기 세션을 지웠다. 다시 로그인하도록 마이로 간다.
      if (outcome === "signed_out") {
        if (router.canDismiss()) router.dismissAll();
        router.navigate("/my");
      }
    } finally {
      setSharing(false);
    }
  };

  const chip = variant === "chip";
  return (
    <View style={chip ? styles.chipWrap : styles.lineWrap}>
      <Pressable
        role="button"
        disabled={!enabled}
        aria-disabled={!enabled}
        onPress={() => void share()}
        style={[chip ? styles.chip : styles.line, !enabled && styles.off]}
      >
        <Text style={chip ? styles.chipLabel : styles.lineLabel}>공유하기</Text>
      </Pressable>
      {state.note ? <Text style={[styles.note, chip && styles.noteLeft]}>{state.note}</Text> : null}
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
