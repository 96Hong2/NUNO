import type { TryOnSlot } from "./try-on-samples.ts";
import {
  KEEP_DETAILS,
  readTryOnEntries,
  SLOT_WORD,
  WEAR_STYLE_LINES,
  type TryOnWear,
} from "./try-on-prompt.ts";

/**
 * 무대 그림을 함께 보내는 「이대로 입히기」 지시문. 그림 차례는 트윈 사진, 겹침 순위 차례의 옷, 무대 그림이다.
 * 얼굴과 체형을 먼저 고정하고, 옷의 크기와 자리는 무대 그림을 따르게 한다.
 * 앱이 보낸 자리, 겹침 순위, 착용 방식만 읽는다. 옷 이름은 견본 옷도 넣지 않는다.
 */

interface PlacedItem {
  slot: TryOnSlot;
  wear?: TryOnWear;
  /** 그림 번호(트윈 사진이 1). 큰 번호가 바깥이다 */
  image: number;
}

const imageOf = (item: PlacedItem) => `(Image ${item.image})`;
const named = (item: PlacedItem) => `the ${SLOT_WORD[item.slot]} ${imageOf(item)}`;

/** 겹침과 착용 상태 줄. 같은 자리 옷이 여럿이면 저마다 적는다 */
function wearingLines(items: readonly PlacedItem[]): string[] {
  const all = (slot: TryOnSlot) => items.filter((item) => item.slot === slot);
  const lines = [
    "Follow the supplied inner-to-outer order where the selected items physically overlap: the larger image number is on top.",
  ];
  for (const top of all("top")) {
    for (const bottom of all("bottom")) {
      lines.push(
        top.image > bottom.image
          ? `Keep ${named(top)} untucked over ${named(bottom)}. Its hem stays outside and below the waistband.`
          : `Tuck ${named(top)} into ${named(bottom)}. The waistband covers the top's hem.`,
      );
    }
  }
  for (const legwear of all("legwear")) {
    for (const shoes of all("shoes")) {
      lines.push(
        legwear.image < shoes.image
          ? `The legwear ${imageOf(legwear)} goes inside ${named(shoes)}.`
          : `The legwear ${imageOf(legwear)} is worn over ${named(shoes)}, covering their top edge.`,
      );
    }
  }
  const outer = all("outer").at(-1);
  for (const neck of all("neck")) {
    if (!outer) {
      lines.push(`Wear ${named(neck)} around the neck.`);
    } else if (neck.image < outer.image) {
      lines.push(
        `Wear ${named(neck)} around the neck with its loose ends inside ${named(outer)}; the neck wrap stays visible above the collar.`,
      );
    } else {
      lines.push(
        `Wear ${named(neck)} around the neck with its loose ends draped outside ${named(outer)}.`,
      );
    }
  }
  for (const hands of all("hands")) lines.push(`Wear ${named(hands)} on both hands.`);
  for (const head of all("head")) {
    lines.push(
      `Wear ${named(head)} on the head. The hair it does not cover keeps its color, length, and style.`,
    );
  }
  const carried = [...all("eyes"), ...all("bag")];
  for (const item of carried) {
    lines.push(
      item.wear
        ? WEAR_STYLE_LINES[item.wear].line(named(item))
        : `Carry ${named(item)} naturally by its own strap or handle.`,
    );
  }
  if (carried.some((item) => item.wear)) lines.push(KEEP_DETAILS);
  lines.push(
    "Follow these instructions even when conventional styling would differ. Do not restyle the outfit.",
  );
  return lines;
}

/** 입력 목록으로 만든 지시문. 읽을 수 없는 목록이면 null 이다. 옷 그림 차례는 `tryOnPlan` 의 `uploadIds` 와 같다 */
export function tryOnLayoutPrompt(manifest: unknown): string | null {
  const entries = readTryOnEntries(manifest);
  if (!entries) return null;
  const items = entries.map(({ slot, wear }, index): PlacedItem => {
    const item: PlacedItem = { slot, image: index + 2 };
    if (wear) item.wear = wear;
    return item;
  });
  const last = items.length + 1;
  const stage = last + 1;
  const onHead = items.some((item) => item.slot === "head" || item.wear === "on_head");
  const blocks = [
    [
      "This is a constrained wardrobe edit of Image 1. Only the clothing and accessories change. The character is not redrawn, restyled, or re-proportioned.",
    ],
    [
      "PRIORITY ORDER (when goals conflict, the earlier one wins)",
      "1. The face and head of Image 1, unchanged.",
      "2. The body proportions and silhouette of Image 1, unchanged.",
      "3. Each item's exact design, taken from its own image.",
      `4. Item size, length, and placement as shown in Image ${stage}.`,
      "5. Items that look really worn on this specific body.",
    ],
    [
      "INPUT REFERENCES",
      "Image 1: the original character. It is the canvas to edit and the only reference for the character, background, and framing.",
      items.length === 1
        ? "Image 2: the selected item."
        : `Images 2 through ${last}: the ${items.length} selected items, in inner-to-outer order.`,
      ...items.map((item) => `Image ${item.image}: ${SLOT_WORD[item.slot]}.`),
      `Image ${stage}: the user's intended layout, made by pasting flat cutouts of the items onto Image 1 in the same frame.`,
    ],
    [
      "LOCKED FACE AND HEAD",
      "Do not redraw the face. Reproduce it from Image 1 exactly: face width and length, jaw and chin, cheek fullness, eye size, shape, and spacing, iris color, eyebrows, nose, lips, expression, skin tone, blush, freckles, and makeup.",
      "Do not make the eyes smaller, the face wider, rounder, or longer, or the skin more textured. Keep the same rendering style and finish as Image 1.",
      "Keep the head the same size relative to the shoulders and the full body as in Image 1.",
      `Keep the hair exactly as in Image 1: color, bangs, parting, length, braids or loose strands, and which strands fall in front of the shoulders. Hair in front of the body stays in front of the new items${onHead ? ", changed only where an item physically sits on the head" : ""}.`,
    ],
    [
      "LOCKED BODY",
      "The output frame matches Image 1. The crown, chin, shoulders, waist, hips, knees, and feet stay at the same heights, and the figure keeps the same width and position.",
      "Keep the same shoulder width, torso length, waist, hip width, arm and leg length and thickness, hands, and stance. Do not lengthen or slim the legs, and do not shrink or enlarge the head.",
      "Fit the items to this body. Never reshape the body to suit the items.",
    ],
    [
      "EXACT ITEMS",
      "Use every selected item exactly once. Copy each item's colors, materials, patterns, seams, trims, closures, logos, hardware, straps, and proportions from its own image. Do not redesign, recolor, simplify, or add details.",
    ],
    ["REQUIRED WEARING STATE", ...wearingLines(items)],
    [
      "SIZE AND PLACEMENT",
      `Image ${stage} shows where each item sits on this body and how large it is. Match shoulder lines, sleeve ends, hem heights, widths, and coverage to Image ${stage} as closely as a real garment allows. A hem at mid-thigh, the knee, or the ankle in Image ${stage} ends at that same landmark.`,
      `Where Image ${stage} conflicts with a wearing instruction above (for example a bag held in the hand or eyewear pushed up on the head), follow the wearing instruction.`,
      `The cutouts in Image ${stage} are flat and may cover hair, hands, or skin. Do not copy cutout edges, gaps, floating items, or hidden hair.`,
    ],
    [
      "REALLY WORN",
      "The items wrap around the body's volume with natural drape, folds, thickness, and contact shadows under the lighting of Image 1. Footwear stands on the floor. Carried items are held or hung with visible contact.",
      "Do not omit, replace, duplicate, or add items. Keep an original top or bottom only where no selected item replaces it.",
      "Keep the original pose, background, floor, lighting, camera, and full-body framing of Image 1. Only minimal arm or hand changes are allowed, as needed to wear or carry an item.",
    ],
    [
      "FINAL CHECK",
      "Compare the result with Image 1: same face, same head size, same hair, same body proportions, same place in the frame, same background. If any of these differ, correct the character, not the items.",
    ],
  ];
  return blocks.map((block) => block.join("\n")).join("\n\n");
}
