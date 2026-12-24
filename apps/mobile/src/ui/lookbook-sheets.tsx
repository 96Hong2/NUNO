import {
  addLookbookTag,
  LOOKBOOK_TITLE_MAX,
  normalizeLookbookTag,
  suggestedLookbookTags,
  titleCounter,
  type PutSheetRow,
  type PutSheetState,
} from "@nuno/lookbook";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { PlusMark } from "./fitting-plus-menu";
import { CHERRY } from "./garment-card";
import { OverlaySheet } from "./overlay-sheet";
import { COLOR, RADIUS, SIZE, SPACE, TEXT } from "./theme";
import { Text } from "./text";
import { TextInput } from "./text-input";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E7E6E3";
const CARD = "#F6F5F3";

/** 줄 왼쪽 책 아이콘. plus 면 책 안에 「+」 */
function BookIcon({ plus = false }: { plus?: boolean }) {
  return (
    <View style={styles.bookIcon}>{plus ? <Text style={styles.bookPlus}>+</Text> : null}</View>
  );
}

/**
 * 룩북 이름 시트. 「새 룩북 만들기」 를 그린다.
 * 이름은 12자에서 잘린다. 비어 있으면 확인 버튼이 회색이고 누르면 알림을 띄운다.
 */
function LookbookNameSheet({
  visible,
  title,
  okLabel,
  initialName,
  onClose,
  onSubmit,
  notify,
}: {
  visible: boolean;
  title: string;
  okLabel: string;
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
  notify: (message: string) => void;
}) {
  const [name, setName] = useState("");
  useEffect(() => {
    if (visible) setName(initialName);
  }, [visible, initialName]);
  const trimmed = name.trim();
  return (
    <OverlaySheet visible={visible} title={title} onClose={onClose} hideClose>
      <View style={styles.field}>
        <TextInput
          aria-label="룩북 이름"
          value={name}
          onChangeText={setName}
          maxLength={LOOKBOOK_TITLE_MAX}
          placeholder="예: 출근룩, 데이트"
          placeholderTextColor="#A9A6A0"
          autoFocus
          style={styles.input}
        />
        <Text style={styles.hint}>12자까지 적을 수 있어요</Text>
      </View>
      <Pressable
        role="button"
        aria-disabled={trimmed === ""}
        onPress={() => (trimmed === "" ? notify("룩북 이름을 입력해 주세요") : onSubmit(trimmed))}
        style={[styles.create, trimmed === "" && styles.createOff]}
      >
        <Text style={[styles.createLabel, trimmed === "" && styles.offLabel]}>{okLabel}</Text>
      </Pressable>
      <Pressable role="button" onPress={onClose} style={styles.textButton}>
        <Text style={styles.textButtonLabel}>닫기</Text>
      </Pressable>
    </OverlaySheet>
  );
}

/** 「새 룩북 만들기」 시트. 책장의 「새 룩북」 카드, 「피팅룸 + 메뉴」 의 「룩북 만들기」, 「룩북에 추가」 시트가 함께 쓴다 */
export function NewLookbookSheet({
  visible,
  onClose,
  onCreate,
  notify,
}: {
  visible: boolean;
  onClose: () => void;
  onCreate: (title: string) => void;
  notify: (message: string) => void;
}) {
  return (
    <LookbookNameSheet
      visible={visible}
      title="새 룩북 만들기"
      okLabel="만들기"
      initialName=""
      onClose={onClose}
      onSubmit={onCreate}
      notify={notify}
    />
  );
}

/**
 * 「룩북 편집」 시트. 룩북 크게 보기 머리 줄 ⋯ 가 연다(서버 룩북만). 이름 칸 오른쪽에 글자 수(n/12),
 * 붙인 태그 칩(× 로 빼기), 「태그 추가」 칸, 「추천 태그」 칩, 「저장」 이다. 태그 규칙은 lookbook 도메인이 정한다.
 */
export function LookbookEditSheet({
  book,
  onClose,
  onSave,
  notify,
}: {
  /** 편집할 룩북. null 이면 시트가 닫혀 있다 */
  book: { title: string; tags: readonly string[] } | null;
  onClose: () => void;
  onSave: (title: string, tags: string[]) => void;
  notify: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  // 시트가 열릴 때만 지금 값으로 채운다. 열린 동안 화면이 룩북을 다시 읽어도 적던 글을 지우지 않는다.
  const wasOpen = useRef(false);
  useEffect(() => {
    const open = book !== null;
    if (open && !wasOpen.current) {
      setName(book.title);
      setTags([...book.tags]);
      setDraft("");
    }
    wasOpen.current = open;
  }, [book]);

  /** 이미 붙인 태그와 같은 글이다. 다시 붙이지 않고 칸만 비운다 */
  const already = (raw: string) => {
    const tag = normalizeLookbookTag(raw);
    return tag !== null && tags.includes(tag);
  };

  const add = (raw: string) => {
    const result = addLookbookTag(tags, raw);
    if (result.error) {
      notify(result.error);
      return false;
    }
    setTags(result.tags);
    return true;
  };

  const save = () => {
    const trimmed = name.trim();
    if (trimmed === "") {
      notify("룩북 이름을 입력해 주세요");
      return;
    }
    // 「태그 추가」 칸에 적어 두고 누르지 않은 태그도 함께 저장한다.
    let next = tags;
    if (draft.trim() !== "" && !already(draft)) {
      const result = addLookbookTag(tags, draft);
      if (result.error) {
        notify(result.error);
        return;
      }
      next = result.tags;
    }
    onSave(trimmed, next);
  };

  return (
    <OverlaySheet visible={book !== null} title="룩북 편집" onClose={onClose} hideClose>
      <View style={styles.group}>
        <Text style={styles.label}>이름</Text>
        <View style={styles.nameField}>
          <TextInput
            aria-label="룩북 이름"
            value={name}
            onChangeText={setName}
            maxLength={LOOKBOOK_TITLE_MAX}
            placeholder="예: 출근룩, 데이트"
            placeholderTextColor="#A9A6A0"
            style={styles.nameInput}
          />
          <Text style={styles.counter}>{titleCounter(name, LOOKBOOK_TITLE_MAX)}</Text>
        </View>
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>태그</Text>
        {tags.length > 0 ? (
          <View style={styles.chipRow}>
            {tags.map((tag) => (
              <Pressable
                key={tag}
                role="button"
                aria-label={`${tag} 태그 삭제`}
                onPress={() => setTags(tags.filter((item) => item !== tag))}
                style={styles.tagOn}
              >
                <Text style={styles.tagOnLabel}>{tag}</Text>
                <Text style={styles.tagX}>×</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.addField}>
          <PlusMark color="#8A8682" size={20} stroke={1.5} />
          <TextInput
            aria-label="태그 추가"
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => {
              if (already(draft)) {
                notify("이미 추가한 태그예요");
                setDraft("");
                return;
              }
              if (add(draft)) setDraft("");
            }}
            placeholder="태그 추가"
            placeholderTextColor="#8A8682"
            returnKeyType="done"
            submitBehavior="submit"
            style={styles.addInput}
          />
        </View>
      </View>
      {suggestedLookbookTags(tags).length > 0 ? (
        <View style={styles.group}>
          <Text style={styles.label}>추천 태그</Text>
          <View style={styles.chipRow}>
            {suggestedLookbookTags(tags).map((tag) => (
              <Pressable
                key={tag}
                role="button"
                aria-label={`추천 태그 ${tag} 추가`}
                onPress={() => add(tag)}
                style={styles.suggest}
              >
                <Text style={styles.suggestLabel}>#{tag}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      <Pressable role="button" onPress={save} style={styles.save}>
        <Text style={styles.saveLabel}>저장</Text>
      </Pressable>
    </OverlaySheet>
  );
}

/**
 * 「룩북에 추가」 시트. 줄과 단추 상태는 lookbook 도메인 putSheetRows, putSheetState 가 정한다.
 * 고르기 전 두 단추는 회색이어도 눌린다. 부르는 쪽이 putBlockedMessage 로 알림을 띄운다.
 */
export function PutLookSheet({
  visible,
  lookTitle,
  rows,
  picked,
  state,
  onPick,
  onNew,
  onCopy,
  onMove,
  onClose,
  followNote = null,
}: {
  visible: boolean;
  lookTitle: string;
  rows: readonly PutSheetRow[];
  picked: string | null;
  state: PutSheetState;
  onPick: (row: PutSheetRow) => void;
  onNew: () => void;
  onCopy: () => void;
  onMove: () => void;
  onClose: () => void;
  /** 안내 끝에 붙이는 「옮긴 룩은 「<룩북>」의 공개 범위를 따라요」. 없으면 null */
  followNote?: string | null;
}) {
  return (
    <OverlaySheet visible={visible} title="룩북에 추가" onClose={onClose}>
      <Text style={styles.subtitle} numberOfLines={1}>
        {lookTitle}
      </Text>
      <ScrollView style={styles.rows}>
        {rows.map((row) => {
          const on = picked === row.id;
          return (
            <Pressable
              key={row.id}
              role="radio"
              aria-checked={on}
              aria-label={`${row.title}, ${row.meta}`}
              onPress={() => onPick(row)}
              style={styles.row}
            >
              <BookIcon />
              <Text style={styles.rowTitle} numberOfLines={1}>
                {row.title}
              </Text>
              <Text style={styles.rowMeta}>{row.meta}</Text>
              {row.already ? null : (
                <View style={[styles.radio, on && styles.radioOn]}>
                  {on ? <View style={styles.radioDot} /> : null}
                </View>
              )}
            </Pressable>
          );
        })}
        <Pressable role="button" onPress={onNew} style={[styles.row, styles.lastRow]}>
          <BookIcon plus />
          <Text style={styles.rowTitle}>새 룩북 만들기</Text>
        </Pressable>
      </ScrollView>
      <View style={styles.divider} />
      <Text style={styles.note}>{followNote ? `${state.note}. ${followNote}` : state.note}</Text>
      <View style={styles.buttons}>
        <Pressable
          role="button"
          aria-disabled={!state.copyReady}
          onPress={onCopy}
          style={[styles.half, styles.copy]}
        >
          <Text style={[styles.halfLabel, !state.copyReady && styles.offLabel]}>복사해서 추가</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-disabled={!state.moveReady}
          onPress={onMove}
          style={[styles.half, state.moveReady ? styles.moveOn : styles.moveOff]}
        >
          <Text style={[styles.halfLabel, state.moveReady ? styles.white : styles.offLabel]}>
            옮기기
          </Text>
        </Pressable>
      </View>
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: SPACE.s8 },
  label: { fontSize: 13, fontWeight: "600", color: COLOR.sub },
  nameField: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: RADIUS.button,
    backgroundColor: COLOR.neutral,
  },
  nameInput: { flex: 1, minWidth: 0, height: 48, fontSize: 16, color: COLOR.ink },
  counter: { fontSize: 12, color: COLOR.muted },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tagOn: {
    height: SIZE.chip,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: SIZE.chip / 2,
    backgroundColor: COLOR.ink,
  },
  tagOnLabel: { fontSize: 14, fontWeight: "500", color: "#fff" },
  tagX: { fontSize: 16, lineHeight: 18, color: "#fff" },
  addField: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: RADIUS.button,
    backgroundColor: COLOR.neutral,
  },
  addInput: { flex: 1, minWidth: 0, height: 48, fontSize: 15, color: COLOR.ink },
  suggest: {
    height: SIZE.chip,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: SIZE.chip / 2,
    borderWidth: 1,
    borderColor: COLOR.line,
    backgroundColor: COLOR.surface,
  },
  save: {
    height: SIZE.button,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS.button,
    backgroundColor: COLOR.ink,
  },
  saveLabel: { ...TEXT.button, color: "#fff" },
  suggestLabel: { fontSize: 14, fontWeight: "500", color: COLOR.ink },
  field: { gap: 8 },
  input: {
    height: 52,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: CARD,
    fontSize: 16,
    color: INK,
  },
  hint: { fontSize: 12, color: SUB },
  create: { alignItems: "center", paddingVertical: 15, borderRadius: 12, backgroundColor: INK },
  createOff: { backgroundColor: LINE },
  createLabel: { color: "#fff", fontSize: 15, fontWeight: "700" },
  textButton: { alignItems: "center", paddingVertical: 6 },
  textButtonLabel: { fontSize: 14, color: SUB },
  subtitle: { marginTop: -12, fontSize: 13, color: SUB },
  rows: { maxHeight: 280 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: LINE,
  },
  lastRow: { borderBottomWidth: 0 },
  bookIcon: {
    width: 15,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderLeftWidth: 3,
    borderRadius: 2,
    borderColor: "#4A4744",
  },
  bookPlus: { fontSize: 12, lineHeight: 13, fontWeight: "700", color: "#4A4744" },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: "600", color: INK },
  rowMeta: { fontSize: 13, color: SUB },
  radio: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: LINE,
  },
  radioOn: { borderColor: CHERRY, borderWidth: 2 },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: CHERRY },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: -20,
    backgroundColor: LINE,
  },
  note: { fontSize: 12, lineHeight: 18, color: SUB },
  buttons: { flexDirection: "row", gap: 8 },
  half: { flex: 1, height: 52, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  copy: { backgroundColor: CARD },
  moveOn: { backgroundColor: INK },
  moveOff: { backgroundColor: LINE },
  halfLabel: { fontSize: 15, fontWeight: "700", color: INK },
  white: { color: "#fff" },
  offLabel: { color: SUB },
});
