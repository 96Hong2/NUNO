// 실제 공급사 한 번 부르기(개발 확인용). 키는 환경 변수에서만 읽는다.
//   node src/composition/provider-smoke.ts [--model=<모델 ID>] <공급사> <결과 파일> <트윈 그림> <옷 그림>...
// 모델을 적지 않으면 그 공급사의 기본 모델(목록의 같은 공급사 첫 줄)을 부른다.
// 결과 파일 옆에 같은 이름의 .json 으로 공급사, 모델, 응답 시간, 청구 추정액, 결과를 남긴다. 키는 적지 않는다.
import { readFile, writeFile } from "node:fs/promises";
import { callProvider } from "../generation/provider.ts";
import { catalogEntry, defaultCatalogEntry, TRY_ON_PROMPT } from "../generation/provider-catalog.ts";
import { openRealProvider, providerAvailability } from "./providers.ts";

const args = process.argv.slice(2);
const modelArg = args.find((arg) => arg.startsWith("--model="))?.slice("--model=".length);
const [provider, outPath, twinPath, ...garmentPaths] = args.filter((arg) => !arg.startsWith("--model="));
if (!provider || !outPath || !twinPath || garmentPaths.length === 0) {
  console.error(
    "쓰는 법: provider-smoke.ts [--model=<모델 ID>] <공급사> <결과 파일> <트윈 그림> <옷 그림>...",
  );
  process.exit(1);
}
const entry = modelArg ? catalogEntry(provider, modelArg) : defaultCatalogEntry(provider);
if (!entry) throw new Error(`목록에 없는 공급사나 모델: ${provider} ${modelArg ?? ""}`);
if (entry.layoutPrompt) {
  throw new Error(`${entry.model} 은 앱이 올린 무대 그림이 있어야 한다. 앱의 「생성 공급사」 에서 골라 만든다`);
}
const adapter = openRealProvider(process.env, provider, entry.model);
if (!adapter) throw new Error(`${provider} 를 쓸 수 없다: ${providerAvailability(process.env, entry)}`);

const outcome = await callProvider(adapter, {
  twinImage: new Uint8Array(await readFile(twinPath)),
  garmentImages: await Promise.all(garmentPaths.map(async (p) => new Uint8Array(await readFile(p)))),
  prompt: TRY_ON_PROMPT,
}).catch((error: unknown) => ({
  kind: "error" as const,
  message: error instanceof Error ? error.message : String(error),
  elapsedMs: 0,
}));
const record: Record<string, unknown> = {
  provider,
  model: entry.model,
  kind: outcome.kind,
  elapsedMs: Math.round(outcome.elapsedMs),
};
if (outcome.kind === "succeeded") {
  await writeFile(outPath, outcome.image);
  record.mimeType = outcome.mimeType;
  record.costUsd = outcome.costUsd;
  record.bytes = outcome.image.byteLength;
} else if (outcome.kind === "refused") {
  record.reason = outcome.reason;
} else if (outcome.kind === "error") {
  record.message = outcome.message;
}
await writeFile(`${outPath}.json`, `${JSON.stringify(record, null, 2)}\n`);
console.log(JSON.stringify(record));
