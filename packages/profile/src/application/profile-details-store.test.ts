import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addProfileDetails, readProfileDetails, saveProfileEdit } from "./profile-details-store";
import { createProfileTable, readProfile } from "./profile-store";

let db: NodeSqliteDatabase;

beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(
    db,
    [
      { version: 1, ...createProfileTable },
      { version: 2, ...addProfileDetails },
    ],
    { versionTable: "schema_migrations" },
  );
});
afterEach(() => db.close());

describe("프로필 편집 저장", () => {
  it("칸을 더한 직후에는 소개가 없고 링크가 비어 있다", async () => {
    expect(await readProfileDetails(db)).toEqual({ bio: null, profileLinks: [] });
  });

  it("이름, 소개, 링크를 함께 저장하고 다시 읽는다", async () => {
    await saveProfileEdit(db, {
      displayName: " 하린 ",
      bio: "출근룩 기록",
      profileLinks: ["instagram.com/nuno"],
    });
    expect((await readProfile(db)).displayName).toBe("하린");
    expect(await readProfileDetails(db)).toEqual({
      bio: "출근룩 기록",
      profileLinks: ["instagram.com/nuno"],
    });
  });

  it("하나라도 받을 수 없으면 이름, 소개, 링크 모두 바꾸지 않는다", async () => {
    await saveProfileEdit(db, {
      displayName: "하린",
      bio: "출근룩",
      profileLinks: ["instagram.com/nuno"],
    });
    await expect(
      saveProfileEdit(db, { displayName: "  ", bio: "새 소개", profileLinks: [] }),
    ).rejects.toThrow("이름은 1~20자로 써 주세요");
    await expect(
      saveProfileEdit(db, { displayName: "세린", bio: "가".repeat(41), profileLinks: [] }),
    ).rejects.toThrow("소개는 40자까지 쓸 수 있어요");
    await expect(
      saveProfileEdit(db, { displayName: "세린", bio: "새 소개", profileLinks: ["https://a.com"] }),
    ).rejects.toThrow("주소가 맞는지 확인해 주세요");
    expect((await readProfile(db)).displayName).toBe("하린");
    expect(await readProfileDetails(db)).toEqual({
      bio: "출근룩",
      profileLinks: ["instagram.com/nuno"],
    });
  });
});
