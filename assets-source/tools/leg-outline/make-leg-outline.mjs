// 트윈 사진(기본 사진과 헤어 칸 사진)마다 사람 가림판에서 두 다리의 왼끝과 오른끝을 줄마다 뽑아
// apps/mobile/assets/twins/leg-outline.json 에 적는다. 앱은 레깅스 같은 옷을 이 폭까지 늘려 그린다.
// 쓰는 법(Node 24 이상): node assets-source/tools/leg-outline/make-leg-outline.mjs [결과 파일]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng } from "../../../e2e/png-pixels.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const TWINS = join(HERE, "../../../apps/mobile/assets/twins");
const OUT = process.argv[2] ?? join(TWINS, "leg-outline.json");
/** 줄 간격(사진 높이 비율) */
const STEP = 0.01;
/** 이웃 줄에서 다리 끝이 이만큼(사진 폭 비율) 넘게 튀면 반바지 밑단이나 발로 보고 멈춘다 */
const JUMP = 0.012;
/** 좌표를 적는 단위. 0~1 비율에 곱해 정수로 적는다 */
const UNIT = 10000;

const folders = [];
for (const twin of readdirSync(TWINS).sort()) {
  if (existsSync(join(TWINS, twin, "mask.png"))) folders.push(join(TWINS, twin));
  const hair = join(TWINS, twin, "hair");
  if (!existsSync(hair)) continue;
  for (const cell of readdirSync(hair).sort()) {
    if (existsSync(join(hair, cell, "mask.png"))) folders.push(join(hair, cell));
  }
}

/** 그 줄에서 가운데가 x 에 가장 가까운 사람 덩어리의 [왼끝, 오른끝) 픽셀 */
function runNear(mask, y, x) {
  let best = null;
  let start = -1;
  for (let i = 0; i <= mask.width; i += 1) {
    const on = i < mask.width && mask.rgba[(y * mask.width + i) * 4] > 127;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const distance = Math.abs((start + i) / 2 - x);
      if (!best || distance < best.distance) best = { from: start, to: i, distance };
      start = -1;
    }
  }
  return best;
}

const items = {};
for (const folder of folders) {
  const key = relative(TWINS, folder);
  const mask = decodePng(readFileSync(join(folder, "mask.png")));
  const { pose } = JSON.parse(readFileSync(join(folder, "landmarks.json"), "utf8"));
  const knees = [pose[25], pose[26]].sort((a, b) => a[0] - b[0]);
  const kneeRow = Math.round((knees[0][1] + knees[1][1]) / 2 / STEP);
  const legsAt = (row, last) => {
    const y = Math.round(row * STEP * mask.height);
    if (y >= mask.height) return null;
    const legs = [0, 1].map((side) =>
      runNear(mask, y, last ? (last[side * 2] + last[side * 2 + 1]) / 2 : knees[side][0] * mask.width),
    );
    if (!legs[0] || !legs[1] || legs[0].to > legs[1].from) return null;
    const edges = legs.flatMap((leg) => [leg.from, leg.to]);
    if (last && edges.some((edge, i) => Math.abs(edge - last[i]) > JUMP * mask.width)) return null;
    return edges;
  };
  const knee = legsAt(kneeRow, null);
  if (!knee) throw new Error(`${key}: 무릎 줄에서 두 다리를 찾지 못했어요`);
  const rows = [knee];
  let first = kneeRow;
  for (let edges = knee; (edges = legsAt(first - 1, edges)); first -= 1) rows.unshift(edges);
  for (let edges = knee; (edges = legsAt(first + rows.length, edges)); ) rows.push(edges);
  items[key] = {
    top: Number((first * STEP).toFixed(4)),
    rows: rows.map((edges) => edges.map((edge) => Math.round((edge / mask.width) * UNIT))),
  };
  console.log(`${key}: ${first}% ~ ${first + rows.length - 1}%`);
}
writeFileSync(
  OUT,
  `{"step":${STEP},"unit":${UNIT},"items":{\n${Object.entries(items)
    .map(([key, item]) => `${JSON.stringify(key)}:${JSON.stringify(item)}`)
    .join(",\n")}\n}}\n`,
);
