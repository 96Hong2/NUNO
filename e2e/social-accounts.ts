import { expect, type Page } from "@playwright/test";
import { sql } from "./e2e-db";
import { API_URL } from "./server-looks";
import { uniqueNickname } from "./signup";

/**
 * 다른 기기의 카카오 시험 계정을 API 로 만들어 닉네임을 저장해 둔다. 저장한 닉네임을 돌려준다.
 * 앱 「카카오로 시작하기」 와 같은 시험 토큰(`dev-kakao:<subject>`)으로 로그인한다.
 */
export async function takeNickname(
  page: Page,
  nickname = uniqueNickname("다른 계정"),
): Promise<string> {
  const login = await page.request.post(`${API_URL}/v1/auth/kakao`, {
    data: { accessToken: `dev-kakao:e2e-other-${crypto.randomUUID()}` },
  });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  const saved = await page.request.put(`${API_URL}/v1/me/nickname`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { nickname },
  });
  expect(saved.ok()).toBe(true);
  return nickname;
}

/** 이 브라우저의 간편 가입 시험 subject. 앱이 처음 가입할 때 기기 저장소에 만든다 */
export async function socialSubject(page: Page): Promise<string> {
  const subject = await page.evaluate(() => localStorage.getItem("nuno.social-dev-subject"));
  if (!subject) throw new Error("간편 가입 시험 subject 가 기기 저장소에 없다");
  return subject;
}

/** 간편 가입 시험 계정의 서버 사용자 ID 와 users.nickname. 서버는 `dev` 신원 `<공급자>:<subject>` 로 둔다 */
export function serverAccount(
  provider: "kakao" | "google",
  subject: string,
): { userId: string; nickname: string } | null {
  const row = sql(
    `SELECT u.id, coalesce(u.nickname, '') FROM auth_identities i JOIN users u ON u.id = i.user_id
      WHERE i.provider = 'dev' AND i.subject = '${provider}:${subject}'`,
  );
  if (!row) return null;
  const [userId = "", nickname = ""] = row.split("|");
  return { userId, nickname };
}
