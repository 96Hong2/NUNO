import { expect, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

/** 이 계정의 토큰으로 서버를 부른다 */
export async function send<T>(
  page: Page,
  token: string,
  method: "GET" | "PUT" | "POST",
  path: string,
  data?: object,
): Promise<T> {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** 「전체 공개」 새 계정으로 로그인해 룩 하나를 저장한다. 돌려주는 함수로 그 룩의 게시물을 올린다 */
export async function poster(page: Page, prefix: string) {
  const token = await signInWithGold(page, 20);
  await send(page, token, "PUT", "/v1/me/nickname", { nickname: uniqueNickname(prefix) });
  await send(page, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const jobId = await makeResult(page, token, COAT);
  const lookId = await keepResult(page, token, jobId, COAT);
  const post = async (body: string): Promise<string> => {
    const { postId } = await send<{ postId: string }>(page, token, "POST", "/v1/posts", {
      lookId,
      body,
      tags: [],
      sponsored: false,
      visibility: "public",
      clientRequestId: crypto.randomUUID(),
    });
    return postId;
  };
  const { user } = await send<{ user: { id: string } }>(page, token, "GET", "/v1/me");
  return { token, userId: user.id, lookId, post };
}
