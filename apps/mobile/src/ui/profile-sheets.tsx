import {
  addProfileLink,
  BIO_MAX,
  DISPLAY_NAME_MAX,
  PROFILE_LINKS_MAX,
  STYLE_TAGS_MAX,
  toggleStyleTag,
  type ProfileEdit,
} from "@nuno/profile";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useAppToast } from "./app-toast";
import { HashtagText } from "./hashtag-text";
import { OverlaySheet } from "./overlay-sheet";
import { StyleTagChips } from "./style-tag-chips";
import { Text } from "./text";
import { TextInput } from "./text-input";

const INK = "#151314";
const SUB = "#5F5C56";
const LINE = "#E4E1DC";
const PLACEHOLDER = "#A8A49D";

const LINK_REFUSALS = {
  empty: "추가할 링크 주소를 입력해 주세요",
  invalid: "주소가 맞는지 확인해 주세요",
  max: `링크는 ${PROFILE_LINKS_MAX}개까지 추가할 수 있어요`,
  duplicate: "이미 추가한 링크예요",
} as const;

/**
 * 「프로필 편집」 시트에서 고치는 값. 「내 해시태그」 시트에 다녀오는 동안 마이 화면이 이 값을 들고 있다.
 * 「프로필 편집」 을 새로 열면 저장된 값에서 다시 시작한다. 링크 칸에 적고 아직 더하지 않은 글자도 여기에 둔다.
 */
export interface ProfileDraft {
  displayName: string;
  bio: string;
  profileLinks: string[];
  linkInput: string;
}

/** 「프로필 편집」: 이름, 소개, 해시태그(「바꾸기」 는 「내 해시태그」 시트), 프로필 링크. */
export function ProfileEditSheet({
  visible,
  draft,
  styleTags,
  busy,
  nameError = null,
  onChange,
  onPickTags,
  onSave,
  onClose,
}: {
  visible: boolean;
  draft: ProfileDraft;
  styleTags: readonly string[];
  busy: boolean;
  /** 이름 칸 아래 빨간 글. 있으면 칸 테두리도 빨강이다 */
  nameError?: string | null;
  onChange: (draft: ProfileDraft) => void;
  onPickTags: () => void;
  onSave: (edit: ProfileEdit) => void;
  onClose: () => void;
}) {
  const toast = useAppToast();

  const addLink = () => {
    const result = addProfileLink(draft.profileLinks, draft.linkInput);
    if (!result.ok) {
      toast.show(LINK_REFUSALS[result.reason]);
      return;
    }
    onChange({ ...draft, profileLinks: result.links, linkInput: "" });
    toast.show("링크를 추가했어요");
  };

  // 링크 칸에 적고 「링크 추가」 를 누르지 않았으면, 저장할 때 먼저 더해 본다. 더하지 못하면 저장하지 않는다.
  const save = () => {
    if (draft.linkInput.trim() === "") {
      onSave(draft);
      return;
    }
    const result = addProfileLink(draft.profileLinks, draft.linkInput);
    if (!result.ok) {
      toast.show(LINK_REFUSALS[result.reason]);
      return;
    }
    onChange({ ...draft, profileLinks: result.links, linkInput: "" });
    onSave({ ...draft, profileLinks: result.links });
  };

  const removeLink = (index: number) => {
    onChange({ ...draft, profileLinks: draft.profileLinks.filter((_, i) => i !== index) });
    toast.show("링크를 삭제했어요");
  };

  return (
    <OverlaySheet visible={visible} title="프로필 편집" onClose={onClose} maxHeight="80%">
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.field}>
          <Text style={styles.label}>이름</Text>
          <TextInput
            aria-label="이름"
            value={draft.displayName}
            onChangeText={(displayName) => onChange({ ...draft, displayName })}
            placeholder={`${DISPLAY_NAME_MAX}자까지 쓸 수 있어요`}
            placeholderTextColor={PLACEHOLDER}
            aria-invalid={nameError ? true : undefined}
            style={[styles.input, nameError ? styles.inputError : null]}
          />
          {nameError ? (
            <Text role="alert" style={styles.fieldError}>
              {nameError}
            </Text>
          ) : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>소개</Text>
          <TextInput
            aria-label="소개"
            value={draft.bio}
            onChangeText={(bio) => onChange({ ...draft, bio })}
            placeholder={`${BIO_MAX}자까지 쓸 수 있어요`}
            placeholderTextColor={PLACEHOLDER}
            multiline
            style={[styles.input, styles.bio]}
          />
        </View>

        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>해시태그</Text>
            <Pressable role="button" aria-label="해시태그 바꾸기" hitSlop={8} onPress={onPickTags}>
              <Text style={styles.action}>바꾸기</Text>
            </Pressable>
          </View>
          {styleTags.length ? (
            <HashtagText tags={styleTags} style={styles.value} />
          ) : (
            <Text style={styles.placeholder}>아직 고른 해시태그가 없어요</Text>
          )}
        </View>

        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>프로필 링크</Text>
            <Text style={styles.count}>
              {draft.profileLinks.length} / {PROFILE_LINKS_MAX}
            </Text>
          </View>
          {draft.profileLinks.map((link, index) => (
            <View key={link} style={styles.linkRow}>
              <Text style={styles.value} numberOfLines={1}>
                {link}
              </Text>
              <Pressable
                role="button"
                aria-label={`${link} 삭제`}
                hitSlop={8}
                onPress={() => removeLink(index)}
              >
                <Text style={styles.action}>삭제</Text>
              </Pressable>
            </View>
          ))}
          {draft.profileLinks.length < PROFILE_LINKS_MAX ? (
            <View style={styles.linkAdd}>
              <TextInput
                aria-label="프로필 링크 주소"
                value={draft.linkInput}
                onChangeText={(linkInput) => onChange({ ...draft, linkInput })}
                onSubmitEditing={addLink}
                submitBehavior="submit"
                returnKeyType="done"
                placeholder="instagram.com/아이디"
                placeholderTextColor={PLACEHOLDER}
                autoCapitalize="none"
                autoCorrect={false}
                inputMode="url"
                style={[styles.input, styles.linkInput]}
              />
              <Pressable role="button" onPress={addLink} style={styles.addButton}>
                <Text style={styles.addLabel}>링크 추가</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.placeholder}>{LINK_REFUSALS.max}</Text>
          )}
        </View>
      </ScrollView>

      <Pressable
        role="button"
        disabled={busy}
        onPress={save}
        style={StyleSheet.flatten([styles.primary, busy && styles.busy])}
      >
        <Text style={styles.primaryLabel}>저장</Text>
      </Pressable>
    </OverlaySheet>
  );
}

/** 「내 해시태그」: 18개 가운데 다섯 개까지 고른다. 하나도 고르지 않으면 「저장」 이 회색이다. */
export function StyleTagsSheet({
  visible,
  initial,
  busy,
  onSave,
  onClose,
}: {
  visible: boolean;
  initial: readonly string[];
  busy: boolean;
  onSave: (tags: string[]) => void;
  onClose: () => void;
}) {
  const toast = useAppToast();
  // 부르는 쪽이 열 때마다 key 를 바꿔 저장된 태그에서 다시 시작한다. 고르다 닫으면 고른 것을 버린다.
  const [selected, setSelected] = useState<string[]>([...initial]);

  const toggle = (tag: string) => {
    const result = toggleStyleTag(selected, tag);
    if (result.ok) setSelected(result.selected);
    else if (result.reason === "max")
      toast.show(`해시태그는 ${STYLE_TAGS_MAX}개까지 고를 수 있어요`);
  };

  const empty = selected.length === 0;
  return (
    <OverlaySheet
      visible={visible}
      title="내 해시태그"
      onClose={onClose}
      headerAction={
        <Text style={styles.count}>
          {selected.length}/{STYLE_TAGS_MAX}
        </Text>
      }
    >
      <Text style={styles.note}>고른 해시태그는 마이 프로필에 보여요</Text>
      <StyleTagChips selected={selected} onToggle={toggle} />
      <Pressable
        role="button"
        disabled={empty || busy}
        aria-disabled={empty || busy}
        onPress={() => onSave(selected)}
        style={StyleSheet.flatten([styles.primary, empty && styles.idle, busy && styles.busy])}
      >
        <Text style={[styles.primaryLabel, empty && styles.idleLabel]}>저장</Text>
      </Pressable>
    </OverlaySheet>
  );
}

/** 입력 오류 빨강. 와이어프레임 닉네임 겹침 표시와 같다 */
const DANGER = "#B42318";

const styles = StyleSheet.create({
  scroll: { flexShrink: 1 },
  body: { gap: 18, paddingBottom: 4 },
  field: { gap: 8 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { fontSize: 14, fontWeight: "600", color: INK },
  count: { fontSize: 13, color: SUB },
  action: { fontSize: 14, fontWeight: "600", color: INK, textDecorationLine: "underline" },
  value: { flexShrink: 1, fontSize: 15, color: INK },
  placeholder: { fontSize: 15, color: SUB },
  note: { fontSize: 14, lineHeight: 20, color: SUB, marginTop: -4 },
  input: {
    fontSize: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LINE,
    color: INK,
  },
  inputError: { borderColor: DANGER, borderWidth: 1.5 },
  fieldError: { fontSize: 13, color: DANGER, marginTop: -2 },
  bio: { minHeight: 72, textAlignVertical: "top" },
  linkRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    minHeight: 32,
  },
  linkAdd: { flexDirection: "row", gap: 8, alignItems: "center" },
  linkInput: { flex: 1 },
  addButton: {
    height: 46,
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: LINE,
  },
  addLabel: { fontSize: 15, fontWeight: "600", color: INK },
  primary: {
    alignItems: "center",
    justifyContent: "center",
    height: 52,
    borderRadius: 12,
    backgroundColor: INK,
  },
  idle: { backgroundColor: LINE },
  busy: { opacity: 0.6 },
  primaryLabel: { color: "#fff", fontSize: 16, fontWeight: "600" },
  idleLabel: { color: SUB },
});
