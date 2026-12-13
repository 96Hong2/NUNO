import type { Migration } from "@nuno/device-db";
import { addProfileDetails, createProfileTable } from "@nuno/profile";
import {
  createTwinChoiceTable,
  createTwinParamsTable,
  rescaleTwinFaceParams,
  rescaleTwinShoulderParams,
} from "@nuno/twin";
import { createHomeLookTable, createLookTables } from "@nuno/lookbook";
import {
  addGarmentAccessorySpot,
  addGarmentFeedSource,
  addGarmentSampleKey,
  createGarmentDraftTable,
  createGarmentTables,
} from "@nuno/wardrobe";
import { addOutfitItemAdjust, addOutfitItemWear, createOutfitTables } from "@nuno/outfit";
import { createDeviceEventTable } from "@nuno/usage";
import { createShareNoticeTable } from "@nuno/share";
import { createMarketCartTable } from "@nuno/market";
import { createExploreRecentSearchTable } from "@nuno/feed";
import {
  addGenerationRequestLeft,
  createGenerationRequestTable,
  createNotificationReadTable,
} from "@nuno/generation";

/**
 * 기기 DB 판 순서. 각 컨텍스트가 낸 옮기기 단계에 여기서 판 번호를 붙인다. main 에 머지된 판은 고치지 않는다.
 * 판 번호는 1 부터 빈칸 없이 이어야 한다(`@nuno/device-db` 가 검사한다). 갈래끼리 같은 번호를 잡으면 나중에 머지하는 쪽이 다음 번호로 옮긴다.
 */
export const MIGRATIONS: Migration[] = [
  { version: 1, ...createProfileTable },
  { version: 2, ...createTwinChoiceTable },
  { version: 3, ...createGarmentTables },
  { version: 4, ...createOutfitTables },
  { version: 5, ...addGarmentSampleKey },
  { version: 6, ...createLookTables },
  { version: 7, ...createGenerationRequestTable },
  { version: 8, ...addGenerationRequestLeft },
  { version: 9, ...addProfileDetails },
  { version: 10, ...createNotificationReadTable },
  { version: 11, ...createDeviceEventTable },
  { version: 12, ...createTwinParamsTable },
  { version: 13, ...createShareNoticeTable },
  { version: 14, ...createGarmentDraftTable },
  { version: 15, ...addOutfitItemAdjust },
  { version: 16, ...addGarmentAccessorySpot },
  { version: 17, ...createMarketCartTable },
  { version: 18, ...createHomeLookTable },
  { version: 19, ...createExploreRecentSearchTable },
  { version: 20, ...addGarmentFeedSource },
  { version: 21, ...rescaleTwinFaceParams },
  { version: 22, ...rescaleTwinShoulderParams },
  { version: 23, ...addOutfitItemWear },
];

export const VERSION_TABLE = "schema_migrations";
