import { listLooks, searchLookbooks, searchLooks } from "@nuno/lookbook";
import {
  isSampleGarmentKey,
  listSavedOutfits,
  RECOMMENDED_LOOKS,
  SAMPLE_GARMENTS,
  samplePiece,
  searchOutfits,
  type Outfit,
  type SampleGarmentKey,
} from "@nuno/outfit";
import { searchGarments, type ClosetKey } from "@nuno/wardrobe";
import { getDeviceDb } from "./device-db";
import { loadShelfBooks } from "./lookbook";
import { changeOutfit, wearSamples } from "./outfit";
import { loadCurrentTwin } from "./twin";
import { searchGarmentCards } from "./wardrobe";

// 「검색」: 코디와 상품은 기기에 있는 자료만 찾고, 「룩북」 묶음은 가입했으면 서버 룩북 목록을 받아 찾는다.
// 맞춤 규칙은 세 컨텍스트 도메인의 검색 함수가 갖고, 여기서는 각 결과를 묶음으로 이어 붙이기만 한다.

/** 「코디」 묶음 한 줄. 종류 글은 줄 왼쪽에 보인다 */
export type SearchOutfitHit =
  | { kind: "saved"; key: string; name: string; outfit: Outfit }
  | { kind: "recommended"; key: string; name: string; outfit: Outfit }
  | { kind: "look"; key: string; id: string; name: string };

/** 「상품」 묶음 카드 하나. 옷장 옷과 기본 제공 옷 */
export type SearchProductHit =
  | { kind: "closet"; key: string; id: string; name: string; closet: ClosetKey; thumbUri: string }
  | { kind: "sample"; key: string; name: string; sampleKey: SampleGarmentKey };

/** 「룩북」 묶음 한 줄. 누르면 그 룩북 크게 보기가 열린다 */
export interface SearchLookbookHit {
  key: string;
  id: string;
  title: string;
  tags: string[];
  lookCount: number;
}

export interface SearchResult {
  outfits: SearchOutfitHit[];
  products: SearchProductHit[];
}

/** 「코디」 와 「상품」 묶음. 기기 자료만 찾아 서버를 기다리지 않는다 */
export async function searchDevice(query: string): Promise<SearchResult> {
  const { db } = await getDeviceDb();
  const [twinKey, saved, looks, garments] = await Promise.all([
    loadCurrentTwin(),
    listSavedOutfits(db),
    listLooks(db),
    searchGarmentCards(query),
  ]);
  const savedRows = saved.map((item) => ({ ...item, name: item.title }));
  const recommended = RECOMMENDED_LOOKS[twinKey] ?? [];
  const samples = Object.keys(SAMPLE_GARMENTS)
    .filter(isSampleGarmentKey)
    .map((sampleKey) => ({ sampleKey, name: SAMPLE_GARMENTS[sampleKey].name }));

  const outfits: SearchOutfitHit[] = [
    ...searchOutfits(savedRows, query).map((item): SearchOutfitHit => ({
      kind: "saved",
      key: `saved:${item.id}`,
      name: item.name,
      outfit: item.outfit,
    })),
    ...searchLooks(looks, query).map((look): SearchOutfitHit => ({
      kind: "look",
      key: `look:${look.id}`,
      id: look.id,
      name: look.title,
    })),
    ...searchOutfits(recommended, query).map((look): SearchOutfitHit => ({
      kind: "recommended",
      key: `reco:${look.key}`,
      name: look.name,
      outfit: look.items.map(samplePiece),
    })),
  ];
  const products: SearchProductHit[] = [
    ...garments.map((garment): SearchProductHit => ({
      kind: "closet",
      key: `g:${garment.id}`,
      id: garment.id,
      name: garment.name,
      closet: garment.closet,
      thumbUri: garment.thumbUri,
    })),
    ...searchGarments(samples, query).map((sample): SearchProductHit => ({
      kind: "sample",
      key: `s:${sample.sampleKey}`,
      name: sample.name,
      sampleKey: sample.sampleKey,
    })),
  ];
  return { outfits, products };
}

/** 「룩북」 묶음. 가입 전이면 빈 목록이고, 서버를 읽지 못하면 null 이다 */
export async function searchServerLookbooks(query: string): Promise<SearchLookbookHit[] | null> {
  const books = await loadShelfBooks();
  return books && searchLookbooks(books, query).map((book) => ({ ...book, key: `book:${book.id}` }));
}

/** 「코디」 묶음의 「내 코디」, 추천 코디 줄: 그 코디를 지금 트윈에 입힌다 */
export async function wearSearchOutfit(outfit: Outfit): Promise<void> {
  await changeOutfit(outfit);
}

/** 「상품」 묶음의 기본 제공 옷 카드: 그 옷을 지금 코디에 입힌다 */
export async function wearSearchSample(sampleKey: SampleGarmentKey): Promise<void> {
  await wearSamples([sampleKey]);
}
