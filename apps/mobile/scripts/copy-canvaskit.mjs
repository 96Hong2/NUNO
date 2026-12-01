// Skia 웹이 읽는 canvaskit.wasm(약 8MB)을 node_modules 에서 apps/mobile/public 으로 복사한다.
// 공개 저장소에 큰 바이너리를 넣지 않으려고 웹 서버를 띄우기 직전에 복사한다(.gitignore 에 있다).
// 원본을 찾지 못하면 0 이 아닌 값으로 끝나 뒤에 붙은 웹 서버 명령이 돌지 않는다.
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(appDir, "package.json"));

let source;
try {
  // Skia 웹은 canvaskit-wasm 의 full 빌드를 쓴다. Skia 가 의존하는 판을 Skia 자리에서 찾는다.
  const skiaRequire = createRequire(require.resolve("@shopify/react-native-skia/package.json"));
  source = skiaRequire.resolve("canvaskit-wasm/bin/full/canvaskit.wasm");
  statSync(source);
} catch (error) {
  console.error(`canvaskit.wasm 을 찾지 못했다. pnpm install 을 다시 돌린다. (${error.message})`);
  process.exit(1);
}

const target = join(appDir, "public", "canvaskit.wasm");
mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
console.log(`canvaskit.wasm 복사: ${target}`);
