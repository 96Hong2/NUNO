import { MAX_UPLOADS_PER_JOB } from "./upload-check.ts";
import { SAMPLE_TRY_ON, SLOT_LAYER, type TryOnSlot } from "./try-on-samples.ts";

/**
 * 「이대로 입히기」 겹침 지시문. 앱은 무대에 그리는 옷마다 자리(slot)와 겹침 순위(layer, 안쪽이 0)를 싣는다.
 * 서버는 순위 차례로 옷 그림을 트윈 사진 뒤에 붙이고, 같은 차례로 지시문의 그림 번호를 매긴다.
 * 지시문 글은 서버가 정한 문장만 쓴다. 옷 이름은 기본 제공 옷만 서버 견본 목록에서 가져온다.
 * 내 옷 이름은 사용자가 자유롭게 적은 글이라 넣지 않는다.
 */

const SLOT_WORD: Record<TryOnSlot, string> = {
  legwear: "legwear",
  shoes: "shoes",
  bottom: "bottom",
  top: "top",
  outer: "outerwear",
  bag: "bag",
  hands: "gloves",
  neck: "scarf",
  head: "headwear",
};
const SLOTS = new Set<string>(Object.keys(SLOT_WORD));

interface PromptItem {
  slot: TryOnSlot;
  /** 기본 제공 옷 이름. 내 옷은 없다 */
  name?: string;
  /** 무대 위 세로 범위(몸 높이 백분율). 기본 제공 옷만 있다 */
  span?: { top: number; bottom: number };
  /** 그림 번호(트윈 사진이 1) */
  image: number;
}

// 세로 범위가 없는 옷끼리 몸에서 맞닿는 자리
const TOUCHING = new Set([
  "outer|top",
  "outer|bottom",
  "outer|bag",
  "outer|neck",
  "outer|hands",
  "top|bottom",
  "top|neck",
  "top|bag",
  "top|hands",
  "bottom|legwear",
  "bottom|bag",
  "legwear|shoes",
  "bag|hands",
]);
// 다리 옷은 허리가 늘 하의에 덮여, 하의와 신발하고만 겹침을 따진다
const LEG_PARTNERS = new Set<TryOnSlot>(["bottom", "shoes"]);

function touches(a: PromptItem, b: PromptItem): boolean {
  if (a.slot === "legwear" && !LEG_PARTNERS.has(b.slot)) return false;
  if (b.slot === "legwear" && !LEG_PARTNERS.has(a.slot)) return false;
  if (a.span && b.span) return a.span.top < b.span.bottom && b.span.top < a.span.bottom;
  return TOUCHING.has(`${a.slot}|${b.slot}`) || TOUCHING.has(`${b.slot}|${a.slot}`);
}

/** 기본 겹침 순서와 반대로 놓인 관계(사용자가 「옷 조정」 으로 바꾼 것)만 아래 옷마다 묶는다 */
function chosenRelations(items: readonly PromptItem[]): PromptItem[][] {
  const byUnder = new Map<PromptItem, PromptItem[]>();
  items.forEach((under, i) => {
    for (const over of items.slice(i + 1)) {
      if (!touches(under, over) || SLOT_LAYER[under.slot] <= SLOT_LAYER[over.slot]) continue;
      byUnder.set(under, [...(byUnder.get(under) ?? []), over]);
    }
  });
  return [...byUnder.entries()].map(([under, overs]) => [under, ...overs]);
}

// 사용자가 바꾼 관계(아래 자리|위 자리)를 착용 모습으로 풀어 쓴 말
const CHOSEN_HINT: Record<string, string> = {
  "top|bottom": "the top is tucked into the bottom",
  "neck|outer": "the scarf is tucked inside the outerwear",
  "neck|top": "the scarf is worn under the top",
  "shoes|legwear": "the legwear is pulled over the shoes",
  "outer|top": "the outerwear is worn as an inner layer under the top",
  "outer|bottom": "the outerwear is worn as an inner layer under the bottom",
  "bag|outer": "the bag is worn under the outerwear",
  "bag|top": "the bag is worn under the top",
};

const list = (words: readonly string[]) =>
  words.length <= 1
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
const plural = (slot: TryOnSlot) => slot === "shoes" || slot === "hands";
const tag = (item: PromptItem) =>
  item.name
    ? `"${item.name}" (image ${item.image})`
    : `the ${SLOT_WORD[item.slot]} (image ${item.image})`;

/**
 * 상의가 하의보다 바깥에 놓이고 몸에서 맞닿는 짝. 무대에서 상의가 하의를 덮은 모습이라 꺼내 입기로 적는다.
 * 공급사는 겹침 순서만 적으면 상의를 하의 안에 넣어 입히는 일이 많다.
 */
function untuckedPairs(items: readonly PromptItem[]): [top: PromptItem, bottom: PromptItem][] {
  const pairs: [PromptItem, PromptItem][] = [];
  items.forEach((bottom, i) => {
    if (bottom.slot !== "bottom") return;
    for (const top of items.slice(i + 1)) {
      if (top.slot === "top" && touches(bottom, top)) pairs.push([top, bottom]);
    }
  });
  return pairs;
}

/** 한 옷 아래로 간 관계들의 풀어 쓴 말. 아우터와 가방은 위 옷을 한 문장으로 묶는다 */
function hintsFor(under: PromptItem, overs: readonly PromptItem[]): string[] {
  if (under.slot === "outer" || under.slot === "bag") {
    const words = [...new Set(overs.map((over) => `the ${SLOT_WORD[over.slot]}`))];
    return [`the ${SLOT_WORD[under.slot]} is worn as an inner layer under ${list(words)}`];
  }
  const hints = overs.map((over) => CHOSEN_HINT[`${under.slot}|${over.slot}`]);
  return [...new Set(hints.filter((hint): hint is string => hint !== undefined))];
}

const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ManifestEntry {
  slot: TryOnSlot;
  layer: number;
  uploadId: string;
  name?: string;
  span?: { top: number; bottom: number };
}

/** 입력 목록 옷 하나. 꼴이 틀렸거나, 모르는 견본이거나, 견본 자리가 서버 값과 다르면 null */
function readEntry(raw: unknown): ManifestEntry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, slot, layer, uploadId } = raw as Record<string, unknown>;
  if (typeof id !== "string" || typeof slot !== "string" || !SLOTS.has(slot)) return null;
  if (typeof layer !== "number" || !Number.isInteger(layer) || layer < 0) return null;
  if (typeof uploadId !== "string" || !UPLOAD_ID.test(uploadId)) return null;
  const entry: ManifestEntry = { slot: slot as TryOnSlot, layer, uploadId: uploadId.toLowerCase() };
  if (!id.startsWith("s:")) return entry;
  const sample = Object.hasOwn(SAMPLE_TRY_ON, id.slice(2)) ? SAMPLE_TRY_ON[id.slice(2)] : undefined;
  if (!sample || sample[1] !== slot) return null;
  const [name, , top, bottom] = sample;
  entry.name = name;
  if (top !== undefined && bottom !== undefined) entry.span = { top, bottom };
  return entry;
}

/** 공급사에 보낼 옷 그림 차례(올리기 ID)와 그 차례로 그림 번호를 매긴 지시문 */
export interface TryOnPlan {
  uploadIds: string[];
  prompt: string;
}

/**
 * 판 2 입력 목록으로 옷 그림 차례와 겹침 지시문을 정한다. 모든 옷에 자리, 겹침 순위, 올린 그림이 있고
 * 순위와 그림이 서로 겹치지 않을 때만 만든다. 아니면 null 이고 worker 는 적힌 차례의 그림과 고정 지시문을 쓴다.
 */
export function tryOnPlan(manifest: unknown): TryOnPlan | null {
  const { items: raw, promptVersion } = (manifest ?? {}) as {
    items?: unknown;
    promptVersion?: unknown;
  };
  // 앱 @nuno/generation 의 PROMPT_VERSION 과 같은 판이다. 앱이 판을 올리면 여기도 함께 고친다.
  if (promptVersion !== 2 || !Array.isArray(raw)) return null;
  if (raw.length === 0 || raw.length > MAX_UPLOADS_PER_JOB) return null;
  const entries: ManifestEntry[] = [];
  for (const item of raw) {
    const entry = readEntry(item);
    if (!entry) return null;
    entries.push(entry);
  }
  if (new Set(entries.map((entry) => entry.layer)).size !== entries.length) return null;
  if (new Set(entries.map((entry) => entry.uploadId)).size !== entries.length) return null;
  entries.sort((a, b) => a.layer - b.layer);
  const items = entries.map(({ slot, name, span }, index): PromptItem => {
    const item: PromptItem = { slot, image: index + 2 };
    if (name !== undefined) item.name = name;
    if (span) item.span = span;
    return item;
  });
  return { uploadIds: entries.map((entry) => entry.uploadId), prompt: promptFor(items) };
}

/** 그림 번호 차례(안쪽부터)로 놓인 옷의 지시문 */
function promptFor(items: readonly PromptItem[]): string {
  const n = items.length;
  const shown =
    n === 1
      ? "Image 2 shows 1 clothing item:"
      : `Images 2 to ${n + 1} show ${n} clothing items, ordered from the innermost layer to the outermost layer:`;
  const lines = [
    `Image 1 is a full-body photo of a person. ${shown}`,
    ...items.map(
      (item) =>
        `Image ${item.image}: ${SLOT_WORD[item.slot]}${item.name ? `, "${item.name}"` : ""}.`,
    ),
    `Dress the person in ${n === 1 ? "this item" : `all ${n} items`}. Do not add any garment or accessory that is not shown, such as extra stockings, belts or bags.`,
    "If no item replaces the top or the bottom the person is wearing in image 1, keep that garment from image 1 as it is.",
  ];
  const chosen = chosenRelations(items);
  if (chosen.length === 0) {
    lines.push(
      "Wear the items in the usual way: where two items overlap, the one with the larger image number is on top.",
    );
  } else {
    lines.push(
      "The wearer chose this layering on purpose. Follow it exactly, even if it looks unusual:",
    );
    for (const [under, ...overs] of chosen) {
      if (!under) continue;
      const hints = hintsFor(under, overs);
      const be = plural(under.slot) ? "are covered and show" : "is covered and shows";
      lines.push(
        `- ${tag(under)} ${plural(under.slot) ? "are" : "is"} worn underneath ${list(overs.map(tag))}` +
          `${hints.length ? ` (${hints.join("; ")})` : ""}. Where they overlap, the ${SLOT_WORD[under.slot]} ${be} only where ${overs.length > 1 ? "they do" : "it does"} not reach.`,
      );
    }
    lines.push("Every other overlap follows the image numbers: the larger number is on top.");
  }
  for (const [top, bottom] of untuckedPairs(items)) {
    lines.push(
      `Wear ${tag(top)} untucked, outside ${tag(bottom)}: do not tuck it in, and keep its hem outside the bottom.`,
    );
  }
  lines.push(
    "Keep the person exactly as in image 1: the same face, eye color, facial features, makeup, hair color, hairstyle, hair length and the way the hair falls over the shoulders, body shape, proportions, skin tone and pose.",
  );
  if (items.some((item) => item.slot === "head")) {
    lines.push(
      "The headwear may cover part of the hair, but the visible hair keeps its color, length and style.",
    );
  }
  lines.push(
    "Keep the background, floor, lighting and framing of image 1, and show the full body from head to toe.",
    "Copy each item's color, material, pattern, length, closures and details from its photo. Photorealistic.",
  );
  return lines.join("\n");
}
