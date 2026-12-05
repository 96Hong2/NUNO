import { NICKNAME_TAKEN, type ProfileDetails, type ProfileEdit } from "@nuno/profile";
import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { PUBLIC_PROFILE_FAILED } from "@nuno/social";
import { loadProfileDetails, saveStyleChoice, submitProfileEdit } from "../composition/profile";
import { uploadPublicProfile } from "../composition/social";
import { useAppToast } from "./app-toast";
import { useProfile } from "./profile-gate";
import { ProfileEditSheet, StyleTagsSheet, type ProfileDraft } from "./profile-sheets";

type EditorSheet = { kind: "edit" } | { kind: "tags"; from: "page" | "edit"; key: number } | null;

export interface ProfileEditor {
  /** 저장된 소개와 링크. 읽기 전은 null */
  details: ProfileDetails | null;
  openEdit: () => void;
  /** 「내 해시태그」 를 화면에서 바로 연다. 닫으면 시트 없이 화면으로 돌아간다 */
  openTags: () => void;
  /** 화면 맨 끝에 그리는 「프로필 편집」, 「내 해시태그」 시트 */
  sheets: ReactNode;
}

/**
 * 「프로필 편집」 시트의 고치는 중인 값과 「내 해시태그」 시트 왕복을 맡는다. 마이와 설정이 같이 쓴다.
 * 화면에 들어올 때마다 저장된 소개와 링크를 다시 읽는다.
 */
export function useProfileEditor(): ProfileEditor {
  const { profile, refresh } = useProfile();
  const toast = useAppToast();

  // null 은 아직 읽지 못한 상태다. 읽지 못한 채 「프로필 편집」 을 열면 저장된 소개와 링크를 지울 수 있어 막는다.
  const [details, setDetails] = useState<ProfileDetails | null>(null);
  const readDetails = useCallback(async (): Promise<ProfileDetails | null> => {
    try {
      const loaded = await loadProfileDetails();
      setDetails(loaded);
      return loaded;
    } catch {
      toast.show("프로필을 불러오지 못했어요");
      return null;
    }
  }, [toast]);
  const reloadDetails = useCallback(() => void readDetails(), [readDetails]);
  useFocusEffect(reloadDetails);

  const [sheet, setSheet] = useState<EditorSheet>(null);
  const [draft, setDraft] = useState<ProfileDraft>({
    displayName: "",
    bio: "",
    profileLinks: [],
    linkInput: "",
  });
  const [busy, setBusy] = useState(false);
  // 닉네임이 겹쳐 저장하지 못했는지. 이름 칸 글자가 바뀌거나 시트를 닫으면 풀린다.
  const [nameTaken, setNameTaken] = useState(false);

  const changeDraft = (next: ProfileDraft) => {
    if (next.displayName !== draft.displayName) setNameTaken(false);
    setDraft(next);
  };
  const closeEdit = () => {
    setNameTaken(false);
    setSheet(null);
  };

  const openEditAsync = async () => {
    const saved = details ?? (await readDetails());
    if (!saved) return;
    setDraft({
      displayName: profile.displayName ?? "",
      bio: saved.bio ?? "",
      profileLinks: [...saved.profileLinks],
      linkInput: "",
    });
    setNameTaken(false);
    setSheet({ kind: "edit" });
  };
  const openTagsFrom = (from: "page" | "edit") => setSheet({ kind: "tags", from, key: Date.now() });

  const saveEdit = async (edit: ProfileEdit) => {
    if (busy) return;
    setBusy(true);
    try {
      if ((await submitProfileEdit(edit)) === "taken") {
        setNameTaken(true);
        setBusy(false);
        return;
      }
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
      return;
    }
    setSheet(null);
    toast.show("프로필을 저장했어요");
    setBusy(false);
    // 기기 저장 뒤 남에게 보이는 공개 프로필 값을 올린다. 실패하면 기기 저장은 두고 알린다.
    void uploadPublicProfile().then(
      (outcome) => {
        if (outcome === "failed") toast.show(PUBLIC_PROFILE_FAILED);
      },
      () => toast.show(PUBLIC_PROFILE_FAILED),
    );
    // 저장은 끝났다. 다시 읽기가 실패해도 저장을 되돌리지 않고, 읽기 실패 알림만 띄운다.
    await refresh().catch(() => undefined);
    await readDetails();
  };

  const saveTags = async (tags: string[]) => {
    if (busy || sheet?.kind !== "tags") return;
    const back = sheet.from;
    setBusy(true);
    try {
      await saveStyleChoice(tags);
      await refresh();
      setSheet(back === "edit" ? { kind: "edit" } : null);
      toast.show("내 해시태그를 저장했어요");
      void uploadPublicProfile().then(
        (outcome) => {
          if (outcome === "failed") toast.show(PUBLIC_PROFILE_FAILED);
        },
        () => toast.show(PUBLIC_PROFILE_FAILED),
      );
    } catch (caught) {
      toast.show(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const closeTags = () =>
    setSheet(sheet?.kind === "tags" && sheet.from === "edit" ? { kind: "edit" } : null);

  const sheets = (
    <>
      <ProfileEditSheet
        visible={sheet?.kind === "edit"}
        draft={draft}
        styleTags={profile.styleTags}
        busy={busy}
        nameError={nameTaken ? NICKNAME_TAKEN : null}
        onChange={changeDraft}
        onPickTags={() => openTagsFrom("edit")}
        onSave={(edit) => void saveEdit(edit)}
        onClose={closeEdit}
      />
      {sheet?.kind === "tags" ? (
        <StyleTagsSheet
          key={sheet.key}
          visible
          initial={profile.styleTags}
          busy={busy}
          onSave={(tags) => void saveTags(tags)}
          onClose={closeTags}
        />
      ) : null}
    </>
  );

  return {
    details,
    openEdit: () => void openEditAsync(),
    openTags: () => openTagsFrom("page"),
    sheets,
  };
}
