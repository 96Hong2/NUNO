import type { Page, Route } from "@playwright/test";

interface SwitchRow {
  key: string;
  enabled: boolean;
}

/**
 * 서버의 스위치 응답을 edit 로 바꿔 돌려준다. route.fetch 로 읽지 않는다: 시험이 끝나 브라우저가 닫힐 때
 * 화면이 스위치를 다시 읽는 중이면 그 응답이 지워져, 본문이 통과한 시험이 오류로 끝난다.
 */
async function fulfillSwitches(route: Route, edit: (rows: SwitchRow[]) => SwitchRow[]) {
  const response = await fetch(route.request().url());
  const body = (await response.json()) as { switches: SwitchRow[] };
  await route.fulfill({ status: response.status, json: { switches: edit(body.switches) } });
}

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
    await fulfillSwitches(route, (rows) => [
      ...rows.filter((row) => row.key !== "release_scope_2"),
      { key: "release_scope_2", enabled: scope === "second" },
    ]);
  });
}

/**
 * 앞서 단 응답 바꾸기를 모두 지운다. 응답을 만드는 중인 요청이 있으면 끝날 때까지 기다린다.
 * page.unroute 는 기다리지 않아, 서버로 이미 넘어간 요청에 답하려다 시험이 오류로 끝난다.
 */
export async function unpinSwitches(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: "wait" });
}

/**
 * 이 브라우저가 받는 기능 스위치 하나의 값만 바꾼다. 다른 스위치는 서버 값 그대로다.
 * pinReleaseScope 와 같은 까닭으로 서버 스위치는 건드리지 않는다. 앞서 단 응답 바꾸기(출시 범위 포함)는 모두 지운다.
 */
export async function pinSwitch(page: Page, key: string, enabled: boolean): Promise<void> {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/v1/feature-switches", (route) =>
    fulfillSwitches(route, (rows) =>
      rows.map((row) => (row.key === key ? { ...row, enabled } : row)),
    ),
  );
}
