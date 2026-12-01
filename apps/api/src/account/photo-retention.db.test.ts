import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import { CONSENT_KIND } from "./consent.ts";

// 설정 「사진 보관 안내」 와 동의 화면이 읽는 서버 값 시험. 실제 Postgres 에 붙고, 공급사 줄은 관리자로 바꾼다.
// 보관 기간과 동의 문구 판은 공급사 설정 줄에 있고, 앱은 서버가 준 값을 보인다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-seed-${randomUUID()}`;
const NOW = new Date("2030-05-01T03:00:00Z");
const app = createApp(api, { devRoutes: true, now: () => NOW });

beforeAll(async () => {
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await api.close();
  await admin.close();
});

const call = (path: string, token: string | null, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function devLogin(): Promise<string> {
  const response = await call("/v1/dev/login", null, {
    method: "POST",
    body: { subject: `db-test-${randomUUID()}` },
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

const setSeed = (retentionDays: number, version: number) =>
  admin.query(
    "UPDATE provider_configs SET retention_days = $2, consent_text_version = $3 WHERE provider = $1",
    [SEED_PROVIDER, retentionDays, version],
  );

describe("AI 업체 서버의 사진 보관 기간", () => {
  it("보관 기간은 지금 공급사 설정 줄의 값이다. 새 줄은 30일이고, 7일로 바꾸면 응답도 7일이다", async () => {
    const token = await devLogin();
    // 보관 기간은 동의 화면이 읽는 응답에 함께 온다. 따로 두던 주소는 거뒀다.
    const first = await call("/v1/consents/generation-transfer", token);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ retentionDays: 30, provider: SEED_PROVIDER });
    expect((await call("/v1/consents/generation-transfer/retention", token)).status).toBe(404);

    await setSeed(7, 2);
    try {
      const changed = await call("/v1/consents/generation-transfer", token);
      expect(await changed.json()).toMatchObject({ retentionDays: 7 });
      // 보관 기간과 함께 올린 판이 동의 화면과 내 정보의 지금 판이다.
      expect(await (await call("/v1/consents/generation-transfer", token)).json()).toMatchObject({
        currentVersion: 2,
        provider: SEED_PROVIDER,
      });
      expect(await (await call("/v1/me", token)).json()).toMatchObject({
        consent: { agreed: false, textVersion: null, currentVersion: 2 },
      });
      const oldText = await call("/v1/consents", token, {
        method: "POST",
        body: { kind: CONSENT_KIND, textVersion: 1 },
      });
      expect(oldText.status).toBe(409);
      expect(await oldText.json()).toEqual({ error: "consent_text_outdated" });
      const newText = await call("/v1/consents", token, {
        method: "POST",
        body: { kind: CONSENT_KIND, textVersion: 2 },
      });
      expect(newText.status).toBe(201);
      expect(await (await call("/v1/me", token)).json()).toMatchObject({
        consent: { agreed: true, textVersion: 2, currentVersion: 2 },
      });
    } finally {
      // 보관 기간을 되돌릴 때도 판은 내리지 못하고 한 번 더 올린다.
      await setSeed(30, 3);
    }
  });

  it("판을 올리지 않고 보관 기간, 공급사, 모델, 나라를 바꾸면 설정 줄 UPDATE 가 거절된다", async () => {
    const [before] = await admin.query<{ consent_text_version: number }>(
      "SELECT consent_text_version FROM provider_configs WHERE provider = $1",
      [SEED_PROVIDER],
    );
    const version = before?.consent_text_version ?? 0;
    for (const change of [
      "retention_days = 7",
      `provider = '${SEED_PROVIDER}-다른 업체'`,
      "model = 'm2'",
      "country = '다른 나라'",
    ]) {
      const error = await admin
        .query(`UPDATE provider_configs SET ${change} WHERE provider = $1`, [SEED_PROVIDER])
        .catch((caught: unknown) => caught);
      expect((error as { code?: string }).code).toBe("P0001");
      expect((error as Error).message).toContain("동의 문구 판을 함께 올리거나 새 줄을 만든다");
    }
    const [after] = await admin.query<{ retention_days: number; consent_text_version: number }>(
      "SELECT retention_days, consent_text_version FROM provider_configs WHERE provider = $1",
      [SEED_PROVIDER],
    );
    expect(after).toEqual({ retention_days: 30, consent_text_version: version });
  });

  it("켜 둔 공급사가 없으면 보관 기간은 null 이고 지금 판도 null 이다", async () => {
    const token = await devLogin();
    await admin.query("UPDATE provider_configs SET enabled = false WHERE provider = $1", [
      SEED_PROVIDER,
    ]);
    try {
      expect(await (await call("/v1/consents/generation-transfer", token)).json()).toEqual({
        currentVersion: null,
        provider: null,
        country: null,
        retentionDays: null,
      });
    } finally {
      await admin.query("UPDATE provider_configs SET enabled = true WHERE provider = $1", [
        SEED_PROVIDER,
      ]);
    }
  });

  it("보관 기간이 음수이거나 판이 0 이면 설정 줄에 넣지 못한다", async () => {
    for (const change of [
      "retention_days = -1, consent_text_version = consent_text_version + 1",
      "consent_text_version = 0",
    ]) {
      const error = await admin
        .query(`UPDATE provider_configs SET ${change} WHERE provider = $1`, [SEED_PROVIDER])
        .catch((caught: unknown) => caught);
      expect((error as { code?: string }).code).toBe("23514");
    }
  });
});
