import type { SqlClient } from "../db/sql-client.ts";

// DB 시험 전용. 남의 결과 신고(nuno_submit_report)는 주인 프로필이 열려 있고 그 결과가 공개 룩일 때만 받는다.
// 신고 숨김, 알림, 신고 밀림을 보는 시험이 남의 신고를 넣을 수 있게 결과를 그 상태로 만든다.
// lookbook_visibility 스위치는 부르는 시험 파일이 켜고 끈다.

/** 주인 프로필을 「전체 공개」 로 바꾸고, 결과를 새 「전체 공개」 룩북에 넣는다. 관리자 연결로 부른다 */
export async function openResultToOthers(
  admin: SqlClient,
  ownerId: string,
  resultId: string,
  at: Date,
): Promise<void> {
  await admin.query("UPDATE users SET profile_visibility = 'public' WHERE id = $1", [ownerId]);
  const [book] = await admin.query<{ id: string }>(
    `INSERT INTO lookbooks (user_id, title, visibility, created_at)
     VALUES ($1, '공개', 'public', $2) RETURNING id`,
    [ownerId, at],
  );
  if (!book) throw new Error("룩북 행이 없다");
  await admin.query(
    `INSERT INTO looks (user_id, lookbook_id, result_id, saved_at, twin_version)
     VALUES ($1, $2, $3, $4, 1)`,
    [ownerId, book.id, resultId, at],
  );
}
