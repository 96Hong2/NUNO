import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, signInWithGold } from "./server-looks";

// 기대값은 로드맵 T8 DoD(plan_T8 D8)와 와이어프레임 v29 의 「차단 목록」 화면이다.
// 차단을 만드는 화면은 T9 에서 생기므로 차단 행은 관리자 SQL 로 넣는다.
test.use({ viewport: { width: 390, height: 844 } });

function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "nuno_e2e",
      "-t",
      "-A",
      "-c",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}

async function newUser(page: Page): Promise<string> {
  const login = await page.request.post(`${API_URL}/v1/dev/login`, {
    data: { subject: `e2e-blocked-${crypto.randomUUID()}` },
  });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { userId: string }).userId;
}

async function myUserId(page: Page, token: string): Promise<string> {
  const me = await page.request.get(`${API_URL}/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(me.ok()).toBe(true);
  return ((await me.json()) as { user: { id: string } }).user.id;
}

const toast = (page: Page) => page.getByRole("alert");

test("D8: 시드로 넣은 차단 행이 「차단 목록」 에 보이고, 「차단 해제」 를 누르면 목록과 blocks 행에서 사라진다", async ({
  page,
}) => {
  const token = await signInWithGold(page, 4);
  const me = await myUserId(page, token);
  const named = await newUser(page);
  const unnamed = await newUser(page);
  sql(`UPDATE users SET nickname = 'e2e 차단 대상' WHERE id = '${named}'`);
  sql(
    `INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES
       ('${me}', '${unnamed}', now() - interval '1 hour'), ('${me}', '${named}', now())`,
  );

  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  // 버튼 이름은 aria-label 에서 오므로, 줄 오른쪽에 보이는 글자 「2명」 은 따로 확인한다.
  const blocksRow = page.getByRole("button", { name: "차단 목록 2명" });
  await expect(blocksRow.getByText("2명", { exact: true })).toBeVisible();
  await blocksRow.click();
  await expect(page.getByRole("heading", { name: "차단 목록" })).toBeVisible();
  await expect(page.getByText("e2e 차단 대상", { exact: true })).toBeVisible();
  await expect(page.getByText("이름을 정하지 않은 사용자", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "e2e 차단 대상 차단 해제" }).click();
  await expect(toast(page)).toHaveText("차단을 해제했어요");
  await expect(page.getByText("e2e 차단 대상", { exact: true })).toHaveCount(0);
  expect(
    sql(`SELECT count(*) FROM blocks WHERE blocker_id = '${me}' AND blocked_id = '${named}'`),
  ).toBe("0");

  await page.getByRole("button", { name: "이름을 정하지 않은 사용자 차단 해제" }).click();
  await expect(page.getByText("차단한 사람이 없어요")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(
    page.getByRole("button", { name: "차단 목록 0명" }).getByText("0명", { exact: true }),
  ).toBeVisible();
});
