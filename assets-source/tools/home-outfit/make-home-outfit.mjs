// 홈 무대의 기본 코디 누끼(assets-source/twins/<칸>/home-outfit.png, 599x802)를 초해상도로 키워
// 앱에 넣는 apps/mobile/assets/twins/<칸>/outfit.webp 를 만든다. 칸은 트윈 여섯과 헤어 칸 모두다.
// 쓰는 법(macOS 26 이상, Xcode 명령줄 도구, cwebp): node assets-source/tools/home-outfit/make-home-outfit.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCES = join(HERE, "../../twins");
const TWINS = join(HERE, "../../../apps/mobile/assets/twins");
const SOURCE = "home-outfit.png";
/** 앱에 넣는 그림 크기. 아이폰 홈 무대를 3배 밀도로 채우고, 기본 사진(900x1205)과 비율이 같아 자리가 밀리지 않는다 */
const OUT = { width: 1086, height: 1454 };
const QUALITY = ["-quiet", "-m", "6", "-q", "88", "-alpha_q", "95"];
/** 처음 누끼로 되돌려 견준 값이 이보다 낮으면 그림이 달라진 것으로 보고 멈춘다 */
const MIN_PSNR = 32;
/** 처음 누끼를 그냥 늘린 것보다 윤곽이 이 배수만큼은 세야 한다 */
const MIN_SHARP = 1.3;

/** 앱에 그림이 있어야 하는 칸(점 파일이 있는 폴더) */
const cells = readdirSync(TWINS)
  .sort()
  .flatMap((twin) => {
    const hair = join(TWINS, twin, "hair");
    const samples = existsSync(hair)
      ? readdirSync(hair)
          .sort()
          .map((cell) => join(hair, cell))
      : [];
    return [join(TWINS, twin), ...samples];
  })
  .filter((folder) => existsSync(join(folder, "landmarks.json")))
  .map((folder) => relative(TWINS, folder));
const missing = cells.filter((cell) => !existsSync(join(SOURCES, cell, SOURCE)));
if (missing.length > 0) throw new Error(`누끼가 없는 칸: ${missing.join(", ")}`);

const work = mkdtempSync(join(tmpdir(), "nuno-home-outfit-"));
try {
  const build = (name) => {
    const tool = join(work, name);
    execFileSync("swiftc", ["-O", join(HERE, `${name}.swift`), "-o", tool], { stdio: "inherit" });
    return tool;
  };
  const [upscale, compare] = [build("upscale-cutout"), build("compare-cutout")];
  const made = (index, type) => join(work, `${index}.${type}`);
  execFileSync(upscale, [
    ...[OUT.width, OUT.height].map(String),
    ...cells.flatMap((cell, index) => [join(SOURCES, cell, SOURCE), made(index, "png")]),
  ]);

  const failed = [];
  cells.forEach((cell, index) => {
    execFileSync("cwebp", [...QUALITY, made(index, "png"), "-o", made(index, "webp")]);
    const original = join(SOURCES, cell, "outfit-source.png");
    const line = execFileSync(compare, [
      join(SOURCES, cell, SOURCE),
      made(index, "webp"),
      ...(existsSync(original) ? [original] : []),
    ])
      .toString()
      .trim();
    console.log(`${cell} ${line}`);
    const read = (name) => Number(new RegExp(`${name}=([\\d.]+)`).exec(line)?.[1]);
    if (!(read("psnr") >= MIN_PSNR && read("sharp") >= MIN_SHARP)) failed.push(cell);
  });
  if (failed.length > 0) throw new Error(`기준에 못 미친 그림: ${failed.join(", ")}`);
  cells.forEach((cell, index) =>
    copyFileSync(made(index, "webp"), join(TWINS, cell, "outfit.webp")),
  );
  console.log(`${cells.length}장 완료`);
} finally {
  rmSync(work, { recursive: true });
}
