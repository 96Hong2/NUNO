import type { Page } from "@playwright/test";

/**
 * 이 브라우저가 받는 출시 범위 스위치(release_scope_2) 값만 바꾼다. 다른 스위치는 서버 값 그대로다.
 * 서버 스위치를 바꾸면 같은 e2e DB 를 쓰는 다른 시험이 흔들려 응답만 바꾼다.
 * "unread" 는 스위치 요청을 끊어 읽지 못한 경우를 만든다.
 */
export async function pinReleaseScope(
  page: Page,
  scope: "first" | "second" | "unread",
): Promise<void> {
  await page.route("**/v1/feature-switches", async (route) => {
    if (scope === "unread") {
      await route.abort("internetdisconnected");
      return;
    }
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    const others = body.switches.filter((row) => row.key !== "release_scope_2");
    await route.fulfill({
      response,
      json: { switches: [...others, { key: "release_scope_2", enabled: scope === "second" }] },
    });
  });
}

/**
 * 이 브라우저가 받는 기능 스위치 하나의 값만 바꾼다. 다른 스위치는 서버 값 그대로다.
 * pinReleaseScope 와 같은 까닭으로 서버 스위치는 건드리지 않는다. 앞서 단 응답 바꾸기(출시 범위 포함)는 모두 지운다.
 */
export async function pinSwitch(page: Page, key: string, enabled: boolean): Promise<void> {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      response,
      json: { switches: body.switches.map((row) => (row.key === key ? { ...row, enabled } : row)) },
    });
  });
}
