import type { GarmentCategory, GarmentColor } from "./garment-attributes";

// 「검색」 의 「상품」 묶음과 옷 상세 「유사 상품」 의 규칙.

/** 공백을 모두 빼고 소문자로 바꾼 글. 검색어와 이름을 같은 꼴로 견준다 */
function fold(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/** 이름이나 브랜드에 검색어가 들어 있는 옷만 남긴다. 공백과 대소문자는 무시한다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchGarments<T extends { name: string; brand?: string | null }>(
  garments: readonly T[],
  query: string,
): T[] {
  const needle = fold(query);
  if (needle === "") return [];
  return garments.filter(
    (garment) => fold(garment.name).includes(needle) || fold(garment.brand ?? "").includes(needle),
  );
}

/**
 * 「유사 상품」 후보. 옷장 옷은 `closet`, 기본 제공 옷은 `sample` 이다.
 * 기본 제공 옷은 색 칸이 없어 color 가 null 이다.
 */
export interface SimilarCandidate {
  id: string;
  kind: "closet" | "sample";
  category: GarmentCategory;
  color: GarmentColor | null;
  name: string;
}

export const SIMILAR_MAX = 5;

const words = (name: string) => new Set(name.trim().toLowerCase().split(/\s+/).filter(Boolean));

/** 같은 분류인 후보의 점수: 색이 같으면 2점, 이름 낱말이 하나라도 겹치면 1점 */
export function similarScore(target: SimilarCandidate, candidate: SimilarCandidate): number {
  if (candidate.category !== target.category) return 0;
  const sameColor = target.color !== null && candidate.color === target.color ? 2 : 0;
  const targetWords = words(target.name);
  const shared = [...words(candidate.name)].some((word) => targetWords.has(word)) ? 1 : 0;
  return sameColor + shared;
}

/**
 * 고른 옷과 비슷한 옷. 같은 분류만 보고, 옷장 옷은 점수 2 이상, 기본 제공 옷은 1 이상이면 넣는다.
 * 고른 옷은 id 로만 뺀다. 옷 추가 화면은 이름을 「블랙 상의」 처럼 색과 분류로 붙여 옷장 옷끼리 이름이 같기 쉽다.
 * 기본 제공 옷만 고른 옷이나 앞서 넣은 후보와 이름이 같으면 뺀다. 옷장 옷을 앞에, 그 안에서는 점수 높은 순, 최대 5개다.
 */
export function similarGarments(
  target: SimilarCandidate,
  pool: readonly SimilarCandidate[],
): SimilarCandidate[] {
  const seen = new Set([fold(target.name)]);
  const picked: { candidate: SimilarCandidate; score: number; order: number }[] = [];
  const ordered = [
    ...pool.filter((item) => item.kind === "closet"),
    ...pool.filter((item) => item.kind === "sample"),
  ];
  ordered.forEach((candidate, order) => {
    if (candidate.id === target.id) return;
    const key = fold(candidate.name);
    if (candidate.kind === "sample" && seen.has(key)) return;
    const score = similarScore(target, candidate);
    if (score < (candidate.kind === "closet" ? 2 : 1)) return;
    seen.add(key);
    picked.push({ candidate, score, order });
  });
  return picked
    .sort(
      (a, b) =>
        (a.candidate.kind === b.candidate.kind ? 0 : a.candidate.kind === "closet" ? -1 : 1) ||
        b.score - a.score ||
        a.order - b.order,
    )
    .slice(0, SIMILAR_MAX)
    .map((item) => item.candidate);
}
