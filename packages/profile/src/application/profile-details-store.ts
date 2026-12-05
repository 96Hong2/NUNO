import type { Migration, SqlExecutor } from "@nuno/device-db";
import {
  BIO_MAX,
  DISPLAY_NAME_MAX,
  isValidProfileLinks,
  normalizeBio,
  normalizeDisplayName,
  type ProfileDetails,
} from "../domain";

/** profile 표에 「프로필 편집」 의 소개와 프로필 링크 칸을 더하는 옮기기 단계. */
export const addProfileDetails: Omit<Migration, "version"> = {
  name: "add-profile-details",
  async up(tx) {
    await tx.exec("ALTER TABLE profile ADD COLUMN bio TEXT");
    await tx.exec("ALTER TABLE profile ADD COLUMN profile_links TEXT NOT NULL DEFAULT '[]'");
  },
};

export async function readProfileDetails(db: SqlExecutor): Promise<ProfileDetails> {
  const row = await db.get<{ bio: string | null; profile_links: string }>(
    "SELECT bio, profile_links FROM profile WHERE id = 1",
  );
  if (!row) throw new Error("profile 표에 행이 없다. 옮기기 단계가 돌았는지 본다");
  return { bio: row.bio, profileLinks: JSON.parse(row.profile_links) as string[] };
}

export interface ProfileEdit {
  displayName: string;
  bio: string;
  profileLinks: readonly string[];
}

export interface ValidProfileEdit {
  displayName: string;
  bio: string | null;
  profileLinks: readonly string[];
}

/** 「프로필 편집」 값을 저장할 꼴로 다듬는다. 받을 수 없는 값이면 화면에 띄울 글로 던진다. */
export function validateProfileEdit(edit: ProfileEdit): ValidProfileEdit {
  const name = normalizeDisplayName(edit.displayName);
  if (name === null) throw new Error(`이름은 1~${DISPLAY_NAME_MAX}자로 써 주세요`);
  const bio = normalizeBio(edit.bio);
  if (!bio.ok) throw new Error(`소개는 ${BIO_MAX}자까지 쓸 수 있어요`);
  if (!isValidProfileLinks(edit.profileLinks)) throw new Error("주소가 맞는지 확인해 주세요");
  return { displayName: name, bio: bio.bio, profileLinks: edit.profileLinks };
}

/** 「프로필 편집」 의 「저장」. 이름, 소개, 링크를 한 문장으로 함께 저장한다. 받을 수 없는 값이면 던진다. */
export async function saveProfileEdit(db: SqlExecutor, edit: ProfileEdit): Promise<void> {
  const valid = validateProfileEdit(edit);
  await db.run("UPDATE profile SET display_name = ?, bio = ?, profile_links = ? WHERE id = 1", [
    valid.displayName,
    valid.bio,
    JSON.stringify(valid.profileLinks),
  ]);
}
