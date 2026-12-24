import {
  PROVIDER_CHOOSE_FAILED,
  providerChosenMessage,
  providerDisplayName,
  PROVIDER_LOAD_FAILED,
  providerOptionDetail,
  PROVIDER_ROW_TITLE,
  providerRowValue,
  providerSelectable,
  PROVIDER_SHEET_NOTE,
  type TestProviderOption,
} from "@nuno/generation";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { chooseTestProvider, loadTestProviders } from "../composition/test-provider";
import { useAppToast } from "./app-toast";
import { OverlaySheet } from "./overlay-sheet";
import { Spinner } from "./spinner";
import { COLOR, SIZE, SPACE, TEXT } from "./theme";
import { Text } from "./text";

const SUB = "#5F5C56";

type Load =
  { kind: "loading" } | { kind: "ready"; options: TestProviderOption[] } | { kind: "failed" };

/**
 * 설정 「시험 도구」 의 「생성 공급사」 줄과 고르기 시트. 화면이 `reload` 를 부르면 줄 오른쪽에 고른 공급사를 보이고,
 * 줄을 누르면 서버 목록을 다시 읽고 시트를 연다.
 * 키가 없는 공급사 줄은 눌리지 않는다. 고르면 시트를 닫고 알림을 띄운다.
 */
export function useTestProviderChoice() {
  const toast = useAppToast();
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => {
    setLoad({ kind: "loading" });
    void loadTestProviders().then(
      (options) => setLoad(options ? { kind: "ready", options } : { kind: "failed" }),
      () => setLoad({ kind: "failed" }),
    );
  }, []);

  const openSheet = () => {
    reload();
    setOpen(true);
  };

  const choose = async (option: TestProviderOption) => {
    if (busy || !providerSelectable(option)) return;
    setBusy(true);
    const done = await chooseTestProvider(option.configId).catch(() => false);
    setBusy(false);
    if (!done) {
      toast.show(PROVIDER_CHOOSE_FAILED);
      return;
    }
    setLoad((current) =>
      current.kind === "ready"
        ? {
            kind: "ready",
            options: current.options.map((item) => ({
              ...item,
              selected: item.configId === option.configId,
            })),
          }
        : current,
    );
    setOpen(false);
    toast.show(providerChosenMessage(providerDisplayName(option.provider, option.label)));
  };

  const value = load.kind === "ready" ? providerRowValue(load.options) : "";

  const row = (
    <Pressable role="button" onPress={openSheet} style={styles.row}>
      <Text style={[styles.rowTitle, styles.rowText]}>{PROVIDER_ROW_TITLE}</Text>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );

  const sheet = (
    <OverlaySheet visible={open} title={PROVIDER_ROW_TITLE} onClose={() => setOpen(false)}>
      <Text style={styles.note}>{PROVIDER_SHEET_NOTE}</Text>
      {load.kind === "loading" ? (
        <Spinner aria-label="공급사 목록을 불러오는 중" color={COLOR.ink} />
      ) : null}
      {load.kind === "failed" ? (
        <View style={styles.failed}>
          <Text style={styles.failedText}>{PROVIDER_LOAD_FAILED}</Text>
          <Pressable role="button" onPress={reload} style={styles.retry}>
            <Text style={styles.retryLabel}>다시 불러오기</Text>
          </Pressable>
        </View>
      ) : null}
      {load.kind === "ready" ? (
        <View role="radiogroup" aria-label={PROVIDER_ROW_TITLE}>
          {load.options.map((option, index) => {
            const name = providerDisplayName(option.provider, option.label);
            const selectable = providerSelectable(option);
            return (
              <Pressable
                key={option.configId}
                role="radio"
                aria-label={name}
                aria-checked={option.selected}
                aria-disabled={!selectable}
                disabled={!selectable || busy}
                onPress={() => void choose(option)}
                style={[styles.option, index > 0 && styles.divider]}
              >
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, !selectable && styles.muted]}>{name}</Text>
                  <Text style={styles.rowSub}>{providerOptionDetail(option)}</Text>
                </View>
                <View style={[styles.radio, option.selected && styles.radioOn]} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </OverlaySheet>
  );

  return { row, sheet, reload };
}

const styles = StyleSheet.create({
  row: {
    minHeight: SIZE.row,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACE.s12,
    gap: SPACE.s12,
  },
  option: {
    minHeight: SIZE.row,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACE.s12,
    gap: SPACE.s12,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, lineHeight: 22, fontWeight: "400", color: COLOR.ink },
  rowSub: { fontSize: 13, color: SUB },
  rowValue: { ...TEXT.body, color: COLOR.muted },
  muted: { color: COLOR.muted },
  chevron: { fontSize: 22, color: "#B5B2AC" },
  divider: { borderTopWidth: 1, borderTopColor: COLOR.line },
  note: { fontSize: 14, lineHeight: 22, color: COLOR.ink },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#B5B2AC" },
  radioOn: { borderWidth: 6, borderColor: COLOR.ink },
  failed: { gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: "#EDECEA" },
  failedText: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: COLOR.ink },
  retry: {
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: "#F4F3F1",
  },
  retryLabel: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
});
