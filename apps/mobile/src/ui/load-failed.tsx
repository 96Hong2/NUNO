import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Spinner } from "./spinner";
import { Text } from "./text";
import { COLOR, SPACE, TEXT } from "./theme";

// 서버에서 읽는 동안과 읽지 못했을 때의 안내. 화면이 빈 목록을 「없음」 으로 보이지 않게 한다.

/** 이만큼(ms) 넘게 기다릴 때만 진행 표시를 보인다. 금방 읽히는 화면이 깜박이지 않게 한다 */
const SHOW_AFTER_MS = 300;

/** 목록 화면의 진행 표시 이름 */
export const LIST_LOADING = "목록을 불러오는 중";

/** 버튼을 눌렀는데 서버에 닿지 못했을 때의 알림 */
export const SERVER_UNREACHED = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요";

/** 첫 읽기를 기다리는 동안의 진행 표시 */
export function LoadingMark(props: { label: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.box}>
      {shown ? <Spinner aria-label={props.label} color={COLOR.ink} /> : null}
    </View>
  );
}

/** 보일 것이 하나도 없을 때의 칸. children 은 버튼 아래에 붙는 화면별 링크다 */
export function LoadFailed(props: { message: string; onRetry: () => void; children?: ReactNode }) {
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{props.message}</Text>
      <Pressable role="button" onPress={props.onRetry} style={styles.retry}>
        <Text style={styles.retryLabel}>다시 불러오기</Text>
      </Pressable>
      {props.children}
    </View>
  );
}

/** 일부만 읽었을 때 목록 위에 두는 안내 줄 */
export function PartialLoadFailed(props: { message: string; onRetry: () => void }) {
  return (
    <View role="alert" style={styles.partial}>
      <Text style={styles.partialText}>{props.message}</Text>
      <Pressable role="button" onPress={props.onRetry} hitSlop={8} style={styles.partialRetry}>
        <Text style={styles.retryLabel}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

/** 목록을 내리다 다음 쪽을 받지 못했을 때 목록 끝에 두는 안내 줄. 떠 있는 동안 스크롤로는 다시 부르지 않는다 */
export function MoreLoadFailed(props: { message: string; onRetry: () => void }) {
  return (
    <View style={styles.more}>
      <PartialLoadFailed {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  more: { width: "100%", paddingTop: SPACE.s12 },
  box: { alignItems: "center", gap: 8, paddingVertical: 60, paddingHorizontal: SPACE.gutter },
  title: { ...TEXT.section, color: COLOR.ink, textAlign: "center" },
  retry: {
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 20,
    backgroundColor: COLOR.neutral,
  },
  retryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  partial: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.s12,
    marginHorizontal: SPACE.gutter,
    marginBottom: SPACE.s12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: COLOR.neutral,
  },
  partialText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600", color: COLOR.ink },
  partialRetry: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLOR.surface,
  },
});
