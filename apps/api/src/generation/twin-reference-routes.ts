import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ImageCheck, ResultStore } from "./ports.ts";
import {
  isTwinPreset,
  PARAMS_HASH,
  TWIN_REFERENCE_MAX_BYTES,
  TWIN_REFERENCES_PER_DAY,
  twinReferenceKey,
  type TwinPreset,
} from "./twin-reference.ts";
import { sha256Hex, uploadFormat, type UploadFormat } from "./upload-check.ts";

interface LatestRow {
  account_status: string;
  today_count: number;
  version: number | null;
  params_hash: string | null;
  front_image_key: string | null;
  sha256: string | null;
}

interface AddRow {
  version: number | null;
  sha256: string | null;
  created: boolean;
  key_in_use: boolean;
  error_code: string | null;
}

type TwinEnv = AuthEnv & {
  Variables: { preset: TwinPreset; put: { paramsHash: string; reuse: boolean } };
};

export interface TwinReferenceDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
  check: ImageCheck;
}

/** 사진 바이트를 받는 주소. 앱 전체 본문 상한에서 빠지고 `TWIN_REFERENCE_MAX_BYTES` 상한을 따로 단다. */
export const TWIN_REFERENCE_CONTENT_PATH = /^\/v1\/twin-references\/[^/]+$/;

const TOO_LARGE = { error: "twin_reference_too_large" } as const;

/**
 * 꾸민 트윈 정면 사진 받기. 앱은 꾸민 값의 해시로 서버 최신 판(`GET …/latest`)과 견주고,
 * 다르면 사진을 그려 올린다(`PUT`). 사진은 이미지 검사를 통과해야 저장한다.
 */
export function twinReferenceRoutes({ db, now, store, check }: TwinReferenceDeps): Hono<TwinEnv> {
  const routes = new Hono<TwinEnv>();
  const auth = requireUser(db, now);

  const latest = async (userId: string, preset: TwinPreset): Promise<LatestRow | null> => {
    const [row] = await db.query<LatestRow>(
      "SELECT * FROM nuno_latest_twin_reference($1, $2, $3)",
      [userId, preset, now()],
    );
    return row ?? null;
  };

  /** 마지막 행의 파일이 저장소에 있고 해시가 행과 같은지. 없거나 다르면 그 판은 쓸 수 없다. */
  const fileIntact = async (row: LatestRow): Promise<boolean> => {
    if (!row.front_image_key || !row.sha256) return false;
    const bytes = await store.read(row.front_image_key);
    return bytes !== null && sha256Hex(bytes) === row.sha256;
  };

  const presetParam: MiddlewareHandler<TwinEnv> = async (c, next) => {
    const preset = c.req.param("preset") ?? "";
    if (!isTwinPreset(preset)) return c.json({ error: "not_found" }, 404);
    c.set("preset", preset);
    await next();
  };

  /** 그 프리셋의 쓸 수 있는 마지막 판. 없거나 파일을 잃었으면 둘 다 null 이다. */
  routes.get("/v1/twin-references/:preset/latest", auth, presetParam, async (c) => {
    const row = await latest(c.get("userId"), c.get("preset"));
    if (!row || row.account_status !== "active") return c.json({ error: "account_inactive" }, 403);
    if (row.version === null || !(await fileIntact(row))) {
      return c.json({ version: null, paramsHash: null });
    }
    return c.json({ version: row.version, paramsHash: row.params_hash });
  });

  /**
   * 거절(계정 상태, 하루 상한)과 같은 꾸민 값 확인은 본문을 읽기 전, 이미지 검사 전에 끝낸다.
   * 같은 꾸민 값의 판이 있고 파일이 온전하면 본문을 읽지 않고 200 과 그 판이다.
   */
  const beforeBody: MiddlewareHandler<TwinEnv> = async (c, next) => {
    const paramsHash = c.req.query("paramsHash") ?? "";
    if (!PARAMS_HASH.test(paramsHash)) return c.json({ error: "invalid_params_hash" }, 400);
    if (Number(c.req.header("Content-Length") ?? 0) > TWIN_REFERENCE_MAX_BYTES) {
      return c.json(TOO_LARGE, 413);
    }
    const row = await latest(c.get("userId"), c.get("preset"));
    if (!row || row.account_status !== "active") return c.json({ error: "account_inactive" }, 403);
    const sameParams = row.version !== null && row.params_hash === paramsHash;
    if (sameParams && (await fileIntact(row))) {
      return c.json({ version: row.version, sha256: row.sha256 });
    }
    if (row.today_count >= TWIN_REFERENCES_PER_DAY) {
      return c.json({ error: "twin_reference_daily_limit" }, 429);
    }
    // 같은 꾸민 값인데 파일을 잃은 마지막 판은 다시 쓰지 않고 새 판을 받는다.
    c.set("put", { paramsHash, reuse: !sameParams });
    await next();
  };

  routes.put(
    "/v1/twin-references/:preset",
    auth,
    presetParam,
    beforeBody,
    bodyLimit({ maxSize: TWIN_REFERENCE_MAX_BYTES, onError: (c) => c.json(TOO_LARGE, 413) }),
    async (c) => {
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const format = uploadFormat(bytes);
      if (!format) return c.json({ error: "unsupported_format" }, 415);
      if ((await check.check(bytes)) !== "pass")
        return c.json({ error: "twin_image_blocked" }, 422);
      const { paramsHash, reuse } = c.get("put");
      const row = await save(c.get("userId"), c.get("preset"), paramsHash, bytes, format, reuse);
      if (row?.error_code === "twin_reference_daily_limit")
        return c.json({ error: row.error_code }, 429);
      if (!row || row.error_code || row.version === null) {
        return c.json({ error: row?.error_code ?? "account_inactive" }, 403);
      }
      return c.json({ version: row.version, sha256: row.sha256 }, row.created ? 201 : 200);
    },
  );

  /**
   * 파일을 쓰고 판을 더한다. 새 판이 되지 않았고 같은 키를 가리키는 행도 없으면 방금 쓴 파일을 지운다.
   * 키가 사진 해시를 담으므로 해시가 맞는 파일이 있으면 다시 쓰지 않는다.
   * 그 키의 파일이 없거나 해시가 다르면(손상, 덮어쓰기) 다시 쓴다. 같은 키는 같은 바이트라 다른 판을 해치지 않는다.
   * 처음부터 없던 파일만 지운다. 손상돼 있던 파일은 다른 판이 가리킬 수 있어 바로잡은 채로 둔다.
   */
  async function save(
    userId: string,
    preset: TwinPreset,
    paramsHash: string,
    bytes: Uint8Array,
    format: UploadFormat,
    reuse: boolean,
  ): Promise<AddRow | undefined> {
    const sha256 = sha256Hex(bytes);
    const key = twinReferenceKey(userId, preset, sha256, format);
    const stored = await store.read(key);
    const existed = stored !== null;
    const intact = stored !== null && sha256Hex(stored) === sha256;
    let row: AddRow | undefined;
    try {
      if (!intact) await store.put(key, bytes, format.contentType);
      [row] = await db.query<AddRow>(
        "SELECT * FROM nuno_add_twin_reference($1, $2, $3, $4, $5, $6, $7, $8)",
        [userId, preset, key, sha256, paramsHash, now(), TWIN_REFERENCES_PER_DAY, reuse],
      );
    } finally {
      if (!existed && row?.created !== true && row?.key_in_use !== true) await store.remove(key);
    }
    return row;
  }

  return routes;
}
