// 트윈 사진(기본 사진과 헤어 칸 사진)마다 얼굴 둘레를 잘라 4배 초해상도로 키운 얼굴 확대용 그림 face.jpg 를 만들고,
// 자른 자리를 apps/mobile/assets/twins/face-detail.json 에 적는다. 앱은 얼굴 확대 화면에서 이 그림을 사진 위에 겹쳐 그린다.
// 쓰는 법(macOS 26 이상, Xcode 명령줄 도구): node assets-source/tools/face-detail/make-face-detail.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TWINS = join(HERE, "../../../apps/mobile/assets/twins");
/** 앱에 넣는 그림 크기. 자른 사각과 같은 4:5 비율이다 */
const OUT = { width: 640, height: 800 };
const QUALITY = 0.84;
/** 얼굴 윤곽 점이 모두 자른 사각에 맞춘 타원 반지름의 이 비율 안에 든다. 앱은 0.72 바깥부터 흐리게 그린다 */
const OVAL_REACH = 0.65;
/** 되돌려 견준 값이 이보다 낮으면 얼굴이 달라진 것으로 보고 멈춘다 */
const MIN_PSNR = 32;
// MediaPipe 얼굴 점 가운데 얼굴 윤곽 36점
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

const tool = join(tmpdir(), "nuno-face-detail");
execFileSync("swiftc", ["-O", join(HERE, "face-detail.swift"), "-o", tool], { stdio: "inherit" });

/** 얼굴 윤곽 둘레 상자 가운데에 놓은 4:5 사각(사진 픽셀). 사진 밖으로 나가면 안으로 민다 */
function cropRect(landmarks) {
  const { width, height } = landmarks.image;
  const points = FACE_OVAL.map((i) => [landmarks.face[i][0] * width, landmarks.face[i][1] * height]);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const ratio = OUT.height / OUT.width;
  // 가로 반지름이 1 인 4:5 타원에서 가장 먼 윤곽 점까지의 거리로 반지름을 정한다.
  const reach = Math.max(...points.map(([x, y]) => Math.hypot(x - centerX, (y - centerY) / ratio)));
  const w = Math.ceil((2 * reach) / OVAL_REACH);
  const h = Math.round(w * ratio);
  const x = Math.min(width - w, Math.max(0, Math.round(centerX - w / 2)));
  const y = Math.min(height - h, Math.max(0, Math.round(centerY - h / 2)));
  return { x, y, width: w, height: h };
}

const folders = [];
for (const twin of readdirSync(TWINS).sort()) {
  if (existsSync(join(TWINS, twin, "landmarks.json"))) folders.push(join(TWINS, twin));
  const hair = join(TWINS, twin, "hair");
  if (!existsSync(hair)) continue;
  for (const cell of readdirSync(hair).sort()) {
    if (existsSync(join(hair, cell, "landmarks.json"))) folders.push(join(hair, cell));
  }
}

const items = {};
const failed = [];
for (const folder of folders) {
  const key = relative(TWINS, folder);
  const landmarks = JSON.parse(readFileSync(join(folder, "landmarks.json"), "utf8"));
  const rect = cropRect(landmarks);
  const output = execFileSync(tool, [
    join(folder, "base.jpg"),
    join(folder, "face.jpg"),
    ...[rect.x, rect.y, rect.width, rect.height, OUT.width, OUT.height, QUALITY].map(String),
  ]).toString();
  const psnr = Number(/psnr=([\d.]+)/.exec(output)?.[1]);
  console.log(`${key} ${rect.width}x${rect.height} psnr ${psnr}`);
  if (!(psnr >= MIN_PSNR)) failed.push(key);
  items[key] = rect;
}

writeFileSync(
  join(TWINS, "face-detail.json"),
  `${JSON.stringify({ image: OUT, items }, null, 2)}\n`,
);
if (failed.length > 0) {
  console.error(`원본과 다른 얼굴: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`${folders.length}장 완료`);
