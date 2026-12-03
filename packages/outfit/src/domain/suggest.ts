import { isWorn, type GarmentRef, type Outfit, type OutfitCategory } from "./outfit";

export interface SuggestCandidate {
  ref: GarmentRef;
  category: OutfitCategory;
}

/** 추천에서 앞에 세우는 종류 순서. 액세서리는 추천하지 않는다. */
const ORDER: OutfitCategory[] = ["outer", "top", "bottom", "shoes", "bag"];
export const MAX_SUGGESTIONS = 4;

/**
 * 무대 「추천 코디」 결과: 지금 입지 않은 종류부터, 종류마다 한 벌씩, 4벌까지 고른다.
 * 이미 입은 옷과 액세서리는 뺀다. seed 를 바꾸면(「다시 추천」) 다른 옷을 고른다.
 */
export function suggestGarments<T extends SuggestCandidate>(
  pool: readonly T[],
  outfit: Outfit,
  seed: number,
): T[] {
  const wornCategories = new Set(outfit.map((piece) => piece.category));
  const ordered = [
    ...ORDER.filter((c) => !wornCategories.has(c)),
    ...ORDER.filter((c) => wornCategories.has(c)),
  ];
  const picks: T[] = [];
  for (const category of ordered) {
    const choices = pool.filter((item) => item.category === category && !isWorn(outfit, item.ref));
    if (choices.length === 0) continue;
    const pick = choices[Math.abs(seed) % choices.length];
    if (pick) picks.push(pick);
    if (picks.length >= MAX_SUGGESTIONS) break;
  }
  return picks;
}

/** 「코디 추천」 시트에서 고른 범위. 「내 옷으로만 추천」 은 mine, 「전체 옷장 추천」 은 all 이다 */
export type SuggestScope = "mine" | "all";

/** 추천 후보 하나. owned 는 옷장 「내 옷」 칸에 있는 옷일 때만 true 다(기본 제공 옷은 false) */
export interface PoolCandidate extends SuggestCandidate {
  owned: boolean;
}

/**
 * 범위에 맞는 추천 후보. mine 은 「내 옷」 만, all 은 내 옷과 기본 제공 옷을 모두 쓴다.
 * 어느 범위든 추천하는 종류(액세서리 제외)만 남긴다. 고를 옷이 없으면 빈 목록이다.
 */
export function suggestionPool<T extends PoolCandidate>(
  candidates: readonly T[],
  scope: SuggestScope,
): T[] {
  return candidates.filter(
    (item) => ORDER.includes(item.category) && (scope === "all" || item.owned),
  );
}

/**
 * 「코디 추천」 결과. picks 는 추천 칸을 연다.
 * noCandidates 는 범위 안에 고를 옷이 아예 없을 때, allWorn 은 후보를 모두 입고 있어 더 고를 옷이 없을 때다.
 */
export type SuggestResult<T> =
  | { kind: "picks"; picks: T[] }
  | { kind: "noCandidates" }
  | { kind: "allWorn" };

/** 범위의 후보를 고르고, 비었으면 후보가 없는지 모두 입었는지 가른다. picks 는 후보 원본을 그대로 돌려준다 */
export function suggestInScope<T extends PoolCandidate>(
  candidates: readonly T[],
  scope: SuggestScope,
  outfit: Outfit,
  seed: number,
): SuggestResult<T> {
  const pool = suggestionPool(candidates, scope);
  if (pool.length === 0) return { kind: "noCandidates" };
  const picks = suggestGarments(pool, outfit, seed);
  return picks.length > 0 ? { kind: "picks", picks } : { kind: "allWorn" };
}
