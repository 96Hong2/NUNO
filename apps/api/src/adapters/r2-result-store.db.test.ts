import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { RESULT_URL_TTL_SECONDS } from "../generation/signed-url.ts";
import { createR2ResultStore, type R2ResultStoreConfig } from "./r2-result-store.ts";

// R2 어댑터 시험. pnpm test:db 가 띄운 S3 호환 서버 Garage 의 버킷 둘에 붙는다(scripts/garage.mjs).
// test:db 는 같은 시험을 두 번 돈다. 시험마다 새 사용자 ID 접두어를 써서 앞 회차의 파일에 흔들리지 않는다.
// 서명 주소는 S3 서버가 자기 시계로 만료를 판정한다. 그래서 서명 주소 시험만 지금 시각을 쓴다.
const env = process.env;
const required = [
  "TEST_S3_ENDPOINT",
  "TEST_S3_BUCKET",
  "TEST_S3_ACCESS_KEY_ID",
  "TEST_S3_SECRET_ACCESS_KEY",
  "TEST_S3_OTHER_BUCKET",
  "TEST_S3_OTHER_ACCESS_KEY_ID",
  "TEST_S3_OTHER_SECRET_ACCESS_KEY",
] as const;
const missing = required.filter((name) => !env[name]);
if (missing.length > 0) throw new Error(`${missing.join(", ")} 이 없다. pnpm test:db 로 돌린다`);

const endpoint = env.TEST_S3_ENDPOINT ?? "";
const devConfig: R2ResultStoreConfig = {
  endpoint,
  bucket: env.TEST_S3_BUCKET ?? "",
  accessKeyId: env.TEST_S3_ACCESS_KEY_ID ?? "",
  secretAccessKey: env.TEST_S3_SECRET_ACCESS_KEY ?? "",
};
const releaseConfig: R2ResultStoreConfig = {
  endpoint,
  bucket: env.TEST_S3_OTHER_BUCKET ?? "",
  accessKeyId: env.TEST_S3_OTHER_ACCESS_KEY_ID ?? "",
  secretAccessKey: env.TEST_S3_OTHER_SECRET_ACCESS_KEY ?? "",
};
const store = createR2ResultStore(devConfig);
const releaseStore = createR2ResultStore(releaseConfig);

// 시험이 만든 접두어. Garage 는 test:db 가 통째로 지우지만, 실제 R2 버킷에 붙으면 남으므로 끝에 지운다.
const leftovers: { store: typeof store; prefix: string }[] = [];
const track = (target: typeof store, prefix: string) => {
  leftovers.push({ store: target, prefix });
  return prefix;
};
afterAll(async () => {
  for (const { store: target, prefix } of leftovers) await target.removePrefix(prefix);
}, 180_000);

const bytes = (...values: number[]) => new Uint8Array(values);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const statusOf = async (url: string) => (await fetch(url)).status;

describe("R2 저장소 왕복", () => {
  it("D1: 올리고 읽고 복사하고 지운다. 없는 키 읽기는 null 이고 없는 키 지우기는 오류가 없다", async () => {
    const user = randomUUID();
    track(store, `u/${user}/`);
    const key = `u/${user}/look/a.jpg`;
    const copied = `u/${user}/share/a.jpg`;
    await store.put(key, bytes(1, 2, 3), "image/jpeg");
    expect(await store.read(key)).toEqual(bytes(1, 2, 3));

    await store.copy(key, copied);
    expect(await store.read(copied)).toEqual(bytes(1, 2, 3));

    await store.remove(key);
    expect(await store.read(key)).toBeNull();
    await expect(store.remove(key)).resolves.toBeUndefined();
    expect(await store.read(`gen30/${user}/none.jpg`)).toBeNull();
    expect(await store.listKeys(`u/${user}/`)).toEqual([copied]);
  });

  it("D1: 키 꼴이 아닌 키와 최상위 접두어는 요청 전에 거절한다", async () => {
    const user = randomUUID();
    for (const key of [
      "../x.jpg",
      `/u/${user}/a.jpg`,
      `other/${user}/a.jpg`,
      `u/${user}/../a.jpg`,
    ]) {
      await expect(store.put(key, bytes(1), "image/jpeg")).rejects.toThrow("키 꼴");
      await expect(store.read(key)).rejects.toThrow("키 꼴");
      await expect(store.remove(key)).rejects.toThrow("키 꼴");
    }
    await expect(store.copy(`u/${user}/a.jpg`, "../b.jpg")).rejects.toThrow("키 꼴");
    for (const prefix of ["u/", "gen30/", "job-in/", "preset/", `u/${user}`, "", "/"]) {
      await expect(store.removePrefix(prefix)).rejects.toThrow("접두어");
    }
  });
});

describe("R2 저장소 접두어 지우기", () => {
  it("D2: 한 사용자 접두어 아래 2,005개를 모두 지우고 다른 사용자 파일은 남긴다", async () => {
    const user = randomUUID();
    const other = randomUUID();
    track(store, `u/${user}/`);
    track(store, `u/${other}/`);
    const keys = Array.from({ length: 2005 }, (_, index) => `u/${user}/look/${index}.jpg`);
    for (let start = 0; start < keys.length; start += 50) {
      await Promise.all(
        keys.slice(start, start + 50).map((key) => store.put(key, bytes(7), "image/jpeg")),
      );
    }
    const others = [`u/${other}/look/1.jpg`, `u/${other}/look/2.jpg`, `u/${other}/twin/3.png`];
    for (const key of others) await store.put(key, bytes(8), "image/jpeg");
    expect((await store.listKeys(`u/${user}/`)).length).toBe(2005);

    await store.removePrefix(`u/${user}/`);

    expect(await store.listKeys(`u/${user}/`)).toEqual([]);
    expect((await store.listKeys(`u/${other}/`)).sort()).toEqual([...others].sort());
    // 실제 R2 에 붙으면 2,005번 올리기가 네트워크를 타서 기본 5초를 넘긴다.
  }, 180_000);
});

describe("R2 서명 주소", () => {
  it("D3: 서명 주소는 기한 안에 200 과 올린 바이트를 주고, 서명을 떼면 거절(400 또는 403)이다. 기한은 10분이다", async () => {
    const key = `${track(store, `gen30/${randomUUID()}/`)}result.jpg`;
    await store.put(key, bytes(9, 8, 7), "image/jpeg");
    const now = new Date();
    const signed = await store.signedUrl(key, now);

    const nowSeconds = Math.floor(now.getTime() / 1000);
    expect(signed.expiresAt).toBe(
      new Date((nowSeconds + RESULT_URL_TTL_SECONDS) * 1000).toISOString(),
    );
    const response = await fetch(signed.url);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes(9, 8, 7));

    const unsigned = new URL(signed.url);
    unsigned.search = "";
    // Garage 는 403, R2 는 400(InvalidArgument: Authorization)을 준다. 어느 쪽이든 사진은 오지 않는다.
    expect([400, 403]).toContain(await statusOf(unsigned.toString()));
  });

  it("D3: notAfter 가 10분보다 이르면 그 시각에 끝나고, 지난 뒤에는 거절된다", async () => {
    const key = `${track(store, `u/${randomUUID()}/`)}look/a.jpg`;
    await store.put(key, bytes(1), "image/jpeg");
    const now = new Date();
    const notAfter = new Date(now.getTime() + 2000);
    const signed = await store.signedUrl(key, now, notAfter);

    expect(signed.expiresAt).toBe(
      new Date(Math.floor(notAfter.getTime() / 1000) * 1000).toISOString(),
    );
    expect(await statusOf(signed.url)).toBe(200);
    await wait(3500);
    // R2 와 AWS 는 403, Garage 는 400 을 준다. 어느 쪽이든 사진은 오지 않는다.
    expect([400, 403]).toContain(await statusOf(signed.url));
  });

  it("D3: 생성 입력 사진 키와 남은 시간이 1초 안인 경우는 주소를 만들지 않는다", async () => {
    const user = randomUUID();
    const now = new Date();
    await expect(store.signedUrl(`job-in/${user}/a.png`, now)).rejects.toThrow("결과 파일 키");
    await expect(store.signedUrl("preset/harin/1.jpg", now)).rejects.toThrow("결과 파일 키");
    await expect(
      store.signedUrl(`u/${user}/a.jpg`, now, new Date(now.getTime() + 500)),
    ).rejects.toThrow("기한");
  });
});

describe("R2 버킷별 키", () => {
  it("D4: 개발 버킷 키로는 출시 버킷을 읽거나 쓰지 못한다. 출시 버킷 키도 개발 버킷에 닿지 못한다", async () => {
    const user = randomUUID();
    const key = `${track(releaseStore, `u/${user}/`)}look/a.jpg`;
    await releaseStore.put(key, bytes(5), "image/jpeg");
    expect(await releaseStore.read(key)).toEqual(bytes(5));

    const crossed = createR2ResultStore({ ...devConfig, bucket: releaseConfig.bucket });
    await expect(crossed.put(key, bytes(6), "image/jpeg")).rejects.toMatchObject({
      code: expect.stringMatching(/^r2_(403|AccessDenied)$/) as unknown,
    });
    await expect(crossed.read(key)).rejects.toMatchObject({
      code: expect.stringMatching(/^r2_(403|AccessDenied)$/) as unknown,
    });
    expect(await releaseStore.read(key)).toEqual(bytes(5));

    // 두 설정 파일을 뒤바꿔 줘도 한쪽 키가 모든 버킷에 닿는 경우를 놓치지 않게 반대 방향도 본다.
    const devKey = `${track(store, `u/${user}/`)}look/b.jpg`;
    await store.put(devKey, bytes(7), "image/jpeg");
    const reversed = createR2ResultStore({ ...releaseConfig, bucket: devConfig.bucket });
    await expect(reversed.put(devKey, bytes(8), "image/jpeg")).rejects.toMatchObject({
      code: expect.stringMatching(/^r2_(403|AccessDenied)$/) as unknown,
    });
    await expect(reversed.read(devKey)).rejects.toMatchObject({
      code: expect.stringMatching(/^r2_(403|AccessDenied)$/) as unknown,
    });
  });
});
