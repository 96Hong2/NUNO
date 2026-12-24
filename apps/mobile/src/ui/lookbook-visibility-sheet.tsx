import {
  ACCOUNT_ONLY_ME_NOTICE,
  partialPickState,
  SAVE_FAILED_MESSAGE,
  SOME_LOOKS_LOAD_FAILED,
  VISIBILITY_LABEL,
  VISIBILITY_OPTIONS,
  visibilitySavedMessage,
  type LookbookVisibility,
} from "@nuno/lookbook";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadAccountVisibility } from "../composition/account";
import { loadVisibilityLooks, saveLookbookVisibility } from "../composition/lookbook";
import type { ToastAction } from "./app-toast";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CHERRY } from "./garment-card";
import { LIST_LOADING, LoadingMark, PartialLoadFailed } from "./load-failed";
import { OverlaySheet } from "./overlay-sheet";
import { COLOR, SPACE } from "./theme";
import { ServerPhoto } from "./server-photo";
import { Text } from "./text";

/** 공개 범위 시트 룩 칸 한 장 */
export interface VisibilityLook {
  lookId: string;
  imageUrl: string;
  /** 「일부 공개」 에서 고른 줄 */
  isPublic: boolean;
}

/** 공개 범위를 바꿀 룩북. null 이면 시트가 닫혀 있다 */
export interface VisibilityTarget {
  id: string;
  title: string;
  visibility: LookbookVisibility;
}

/** 책장 표지 아래와 크게 보기 칩 줄의 공개 범위 알약. 누르면 공개 범위 시트를 연다 */
export function VisibilityPill({
  title,
  visibility,
  onPress,
}: {
  title: string;
  visibility: LookbookVisibility;
  onPress: () => void;
}) {
  const label = VISIBILITY_LABEL[visibility];
  return (
    <Pressable
      role="button"
      aria-label={`${title} 공개 범위, ${label}`}
      hitSlop={9}
      onPress={onPress}
      style={[styles.pill, visibility === "private" ? styles.pillPrivate : styles.pillOpen]}
    >
      <Text
        style={[
          styles.pillLabel,
          visibility === "private" ? styles.pillLabelPrivate : styles.pillLabelOpen,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** 라디오 줄: 이름과 설명. 룩북 공개 범위 시트와 설정 「공개 범위」 시트가 함께 쓴다 */
export function VisibilityChoice({
  label,
  description,
  on,
  onPress,
}: {
  label: string;
  description: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      role="radio"
      aria-checked={on}
      aria-label={label}
      onPress={onPress}
      style={[styles.choice, on && styles.choiceOn]}
    >
      <View style={styles.choiceText}>
        <Text style={styles.choiceLabel}>{label}</Text>
        <Text style={styles.choiceDescription}>{description}</Text>
      </View>
      <View style={[styles.radio, on && styles.radioOn]}>
        {on ? <View style={styles.radioDot} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * 「「<이름>」 공개 범위」 시트. 「전체 공개」 와 「비공개」 는 누르면 바로 저장한다.
 * 「일부 공개」 는 룩 칸을 열고, 고른 칸을 고정 버튼 「고른 N개 공개하기」 로 저장한다. 룩 칸만 스크롤된다.
 * 저장이 성공하면 부르는 쪽이 target 을 null 로 바꿔 닫는다.
 */
export function LookbookVisibilitySheet({
  target,
  looks,
  accountOnlyMe,
  busy,
  onSave,
  onRetry,
  onClose,
}: {
  target: VisibilityTarget | null;
  /** 그 룩북의 룩. 읽는 중이면 null, 읽지 못했으면 failed */
  looks: readonly VisibilityLook[] | "failed" | null;
  accountOnlyMe: boolean;
  busy: boolean;
  onSave: (visibility: LookbookVisibility, lookIds: string[]) => void;
  /** 룩을 읽지 못한 칸의 「다시 시도」 */
  onRetry: () => void;
  onClose: () => void;
}) {
  const read = looks === "failed" ? null : looks;
  const [mode, setMode] = useState<LookbookVisibility>("private");
  const [picked, setPicked] = useState<string[]>([]);
  const openId = target?.id ?? null;
  useEffect(() => {
    if (!target) return;
    setMode(target.visibility);
    setPicked([]);
    // 룩북을 바꿔 열 때만 처음 상태로 돌린다
  }, [openId]);
  // 룩을 다 읽으면 「일부 공개」 룩북의 고른 칸을 채운다
  const lookKey = read?.map((look) => `${look.lookId}:${look.isPublic}`).join(",") ?? "";
  useEffect(() => {
    if (!target || !read) return;
    setPicked(
      target.visibility === "partial"
        ? read.filter((look) => look.isPublic).map((look) => look.lookId)
        : [],
    );
  }, [openId, lookKey]);

  const total = read?.length ?? 0;
  const state = partialPickState(picked.length, total);
  const choose = (value: LookbookVisibility) => {
    if (busy) return;
    setMode(value);
    if (value !== "partial") onSave(value, []);
  };
  const toggle = (lookId: string) =>
    setPicked((now) =>
      now.includes(lookId) ? now.filter((id) => id !== lookId) : [...now, lookId],
    );
  const toggleAll = () =>
    setPicked(state.allPicked ? [] : (read ?? []).map((look) => look.lookId));

  return (
    <OverlaySheet
      visible={target !== null}
      title={target ? `「${target.title}」 공개 범위` : ""}
      onClose={onClose}
      maxHeight="90%"
    >
      <View role="radiogroup" style={styles.choices}>
        {VISIBILITY_OPTIONS.map((option) => (
          <VisibilityChoice
            key={option.value}
            label={option.label}
            description={option.description}
            on={mode === option.value}
            onPress={() => choose(option.value)}
          />
        ))}
      </View>
      {accountOnlyMe ? <Text style={styles.notice}>{ACCOUNT_ONLY_ME_NOTICE}</Text> : null}
      {mode === "partial" ? (
        <>
          <View style={styles.pickHead}>
            <Text style={styles.counter}>{state.counter}</Text>
            {total > 0 ? (
              <Pressable role="button" hitSlop={10} onPress={toggleAll} style={styles.selectAll}>
                <Text style={styles.selectAllLabel}>{state.selectAll}</Text>
              </Pressable>
            ) : null}
          </View>
          {looks === null ? <LoadingMark label={LIST_LOADING} /> : null}
          {looks === "failed" ? (
            <PartialLoadFailed message={SOME_LOOKS_LOAD_FAILED} onRetry={onRetry} />
          ) : null}
          <ScrollView style={styles.grid} contentContainerStyle={styles.gridBody}>
            {(read ?? []).map((look, index) => {
              const on = picked.includes(look.lookId);
              return (
                <Pressable
                  key={look.lookId}
                  role="checkbox"
                  aria-checked={on}
                  aria-label={`공개할 룩 ${index + 1}`}
                  onPress={() => toggle(look.lookId)}
                  style={[styles.cell, on && styles.cellOn]}
                >
                  <ServerPhoto uri={look.imageUrl} resizeMode="contain" style={styles.fill} />
                  <View style={[styles.check, on && styles.checkOn]}>
                    {on ? <Text style={styles.checkMark}>✓</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable
            role="button"
            aria-disabled={!state.enabled || busy}
            disabled={!state.enabled || busy}
            onPress={() => onSave("partial", picked)}
            style={[styles.save, state.enabled ? styles.saveOn : styles.saveOff]}
          >
            <Text style={[styles.saveLabel, state.enabled ? styles.white : styles.saveLabelOff]}>
              {state.button}
            </Text>
          </Pressable>
        </>
      ) : null}
    </OverlaySheet>
  );
}

/**
 * 공개 범위 시트를 여닫고 저장한다. 책장과 룩북 크게 보기가 함께 쓴다.
 * 저장이 실패하면 시트를 연 채 「저장하지 못했어요. 다시 시도해 주세요」 와 「다시 시도」 다.
 */
export function useVisibilitySheet({
  notify,
  onSaved,
}: {
  notify: (message: string, actions?: ToastAction[]) => void;
  onSaved: (lookbookId: string, visibility: LookbookVisibility) => void;
}): { open: (target: VisibilityTarget, looks?: VisibilityLook[]) => void; sheet: ReactNode } {
  const [target, setTarget] = useState<VisibilityTarget | null>(null);
  const [looks, setLooks] = useState<VisibilityLook[] | "failed" | null>(null);
  // 다른 룩북으로 시트를 다시 열었으면 앞 룩북의 룩을 받지 않는다
  const openId = useRef<string | null>(null);
  const readLooks = (lookbookId: string) => {
    setLooks(null);
    void loadVisibilityLooks(lookbookId).then((read) => {
      if (openId.current === lookbookId) setLooks(read ?? "failed");
    });
  };
  const [onlyMe, setOnlyMe] = useState(false);
  const [busy, setBusy] = useState(false);

  const open = (next: VisibilityTarget, known?: VisibilityLook[]) => {
    setTarget(next);
    openId.current = next.id;
    if (known) setLooks(known);
    else readLooks(next.id);
    void loadAccountVisibility().then((value) =>
      setOnlyMe(value !== undefined && value !== "public"),
    );
  };

  const save = async (visibility: LookbookVisibility, lookIds: string[]) => {
    if (!target || busy) return;
    setBusy(true);
    const result = await saveLookbookVisibility(target.id, visibility, lookIds);
    setBusy(false);
    if (!result.ok) {
      notify(SAVE_FAILED_MESSAGE, [
        { label: "다시 시도", onPress: () => void save(visibility, lookIds) },
      ]);
      return;
    }
    setTarget(null);
    notify(visibilitySavedMessage(target.title, visibility, result.publicCount, result.unfeatured));
    onSaved(target.id, visibility);
  };

  return {
    open,
    sheet: (
      <LookbookVisibilitySheet
        target={target}
        looks={looks}
        accountOnlyMe={onlyMe}
        busy={busy}
        onSave={(visibility, lookIds) => void save(visibility, lookIds)}
        onRetry={() => target && readLooks(target.id)}
        onClose={() => setTarget(null)}
      />
    ),
  };
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  pillOpen: { backgroundColor: "#FBE9EC" },
  pillPrivate: { backgroundColor: COLOR.neutral },
  pillLabel: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  pillLabelOpen: { color: CHERRY },
  pillLabelPrivate: { color: COLOR.sub },
  choices: { gap: SPACE.s8 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.s12,
    paddingHorizontal: SPACE.s16,
    paddingVertical: SPACE.s12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLOR.line,
  },
  choiceOn: { borderColor: COLOR.ink },
  choiceText: { flex: 1, gap: 2 },
  choiceLabel: { fontSize: 15, lineHeight: 21, fontWeight: "700", color: COLOR.ink },
  choiceDescription: { fontSize: 13, lineHeight: 18, color: COLOR.sub },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "#C9C6C1",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: COLOR.ink },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLOR.ink },
  notice: { fontSize: 13, lineHeight: 19, color: CHERRY },
  pickHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  counter: { fontSize: 14, fontWeight: "700", color: COLOR.ink },
  selectAll: { paddingVertical: 6, paddingHorizontal: 4 },
  selectAllLabel: { fontSize: 14, fontWeight: "600", color: COLOR.sub },
  grid: { maxHeight: 280 },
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
  check: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "#fff",
    backgroundColor: "rgba(21,19,20,0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: CHERRY, borderColor: CHERRY },
  checkMark: { color: "#fff", fontSize: 13, lineHeight: 15, fontWeight: "800" },
  save: { height: 52, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  saveOn: { backgroundColor: COLOR.ink },
  saveOff: { backgroundColor: COLOR.neutral },
  saveLabel: { fontSize: 16, fontWeight: "700" },
  saveLabelOff: { color: COLOR.muted },
  white: { color: "#fff" },
});
