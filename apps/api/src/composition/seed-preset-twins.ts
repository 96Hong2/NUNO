// 프리셋 트윈 여섯의 기본 사진을 저장소 `preset/<프리셋>/1.jpg` 에 넣는다. 판 번호 1 작업의 트윈 입력이다.
// 앱 설치 파일의 `assets/twins/<프리셋>/base.jpg` 를 그대로 쓴다. 같은 그림을 저장소에 둘 두지 않는다.
//   pnpm --filter api seed-preset-twins
// 저장소는 API, worker 와 같은 환경 변수로 연다(NUNO_STORAGE 와 R2 설정, 또는 NUNO_RESULT_DIR 과 NUNO_FILE_URL_SECRET).
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { ResultStore } from "../generation/ports.ts";
import { presetTwinKey, TWIN_PRESETS } from "../generation/twin-reference.ts";
import { openResultStoreOrExit } from "./result-store.ts";

const TWIN_ASSETS = new URL("../../../mobile/assets/twins/", import.meta.url);

/** 여섯 기본 사진을 넣는다. 이미 같은 바이트가 있어도 다시 쓴다. 넣은 키를 돌려준다. */
export async function seedPresetTwins(store: ResultStore): Promise<string[]> {
  const keys: string[] = [];
  for (const preset of TWIN_PRESETS) {
    const bytes = await readFile(new URL(`${preset}/base.jpg`, TWIN_ASSETS));
    const key = presetTwinKey(preset);
    await store.put(key, new Uint8Array(bytes), "image/jpeg");
    keys.push(key);
  }
  return keys;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { store } = openResultStoreOrExit(
    process.env,
    Number(process.env.PORT ?? 8787),
    "프리셋 사진 넣기",
  );
  const keys = await seedPresetTwins(store);
  console.log(`프리셋 트윈 기본 사진 ${keys.length}장을 넣었다: ${keys.join(", ")}`);
}
