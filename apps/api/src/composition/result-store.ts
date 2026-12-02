import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { createR2ResultStore } from "../adapters/r2-result-store.ts";
import type { ResultStore } from "../generation/ports.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** NUNO_RESULT_DIR 가 없을 때의 결과 사진 폴더(apps/api/.local-results). 저장소에 올리지 않는다. */
const DEFAULT_RESULT_DIR = new URL("../../.local-results", import.meta.url).pathname;

/** R2 저장소에 꼭 있어야 하는 설정. 하나라도 없으면 시작하지 않는다. */
export const R2_ENV = [
  "NUNO_R2_ENDPOINT",
  "NUNO_R2_BUCKET",
  "NUNO_R2_ACCESS_KEY_ID",
  "NUNO_R2_SECRET_ACCESS_KEY",
] as const;

export type StorageKind = "local" | "r2";

export interface OpenedResultStore {
  kind: StorageKind;
  store: ResultStore;
  /** 로컬 폴더 저장의 `/v1/files` 서명 키. R2 는 버킷의 서명 주소를 주므로 null 이다. */
  fileSecret: string | null;
}

const present = (value: string | undefined) => (value ?? "").trim().length > 0;

/** `NUNO_STORAGE` 값. 없으면 로컬 폴더다. 모르는 값이면 던진다. */
export function storageKind(env: Env): StorageKind {
  const value = (env.NUNO_STORAGE ?? "").trim();
  if (value === "" || value === "local") return "local";
  if (value === "r2") return "r2";
  throw new Error(`NUNO_STORAGE 는 local 이나 r2 다: ${value}`);
}

/**
 * API, worker, 프리셋 사진 넣기가 같은 환경 변수로 같은 저장소를 연다.
 * - `NUNO_STORAGE=r2`: R2(S3 호환) 비공개 버킷. 설정이 빠지면 빠진 이름을 모두 담아 던진다.
 * - 없거나 `local`: 로컬 폴더와 `/v1/files` 서명 주소. 서명 키(NUNO_FILE_URL_SECRET)가 없으면 던진다.
 */
export function openResultStore(env: Env, port: number): OpenedResultStore {
  if (storageKind(env) === "r2") {
    const missing = R2_ENV.filter((name) => !present(env[name]));
    if (missing.length > 0) {
      throw new Error(
        `NUNO_STORAGE=r2 인데 ${missing.join(", ")} 이 없다. R2 설정을 환경 변수로 넣는다`,
      );
    }
    const store = createR2ResultStore({
      endpoint: env.NUNO_R2_ENDPOINT ?? "",
      bucket: env.NUNO_R2_BUCKET ?? "",
      accessKeyId: env.NUNO_R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: env.NUNO_R2_SECRET_ACCESS_KEY ?? "",
    });
    return { kind: "r2", store, fileSecret: null };
  }
  const secret = env.NUNO_FILE_URL_SECRET;
  if (!secret) {
    throw new Error("NUNO_FILE_URL_SECRET 이 없다. 결과 사진 서명 주소 키를 환경 변수로 넣는다");
  }
  const store = createLocalResultStore({
    dir: env.NUNO_RESULT_DIR ?? DEFAULT_RESULT_DIR,
    secret,
    publicUrl: env.NUNO_PUBLIC_API_URL ?? `http://localhost:${port}`,
  });
  return { kind: "local", store, fileSecret: secret };
}

/** 시작점(main.ts, worker.ts, seed-preset-twins.ts)이 부른다. 설정 오류를 남기고 프로세스를 끝낸다. */
export function openResultStoreOrExit(env: Env, port: number, role: string): OpenedResultStore {
  try {
    return openResultStore(env, port);
  } catch (error) {
    console.error(
      `${role} 를 시작하지 않는다: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
