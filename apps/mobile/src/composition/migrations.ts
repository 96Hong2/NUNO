import type { Migration } from "@nuno/device-db";
import { addProfileDetails, createProfileTable } from "@nuno/profile";
import { createTwinChoiceTable, createTwinParamsTable } from "@nuno/twin";
import { createHomeLookTable, createLookTables } from "@nuno/lookbook";
import {
  addGarmentAccessorySpot,
  addGarmentSampleKey,
  createGarmentDraftTable,
  createGarmentTables,
} from "@nuno/wardrobe";
import { addOutfitItemAdjust, createOutfitTables } from "@nuno/outfit";
import { createDeviceEventTable } from "@nuno/usage";
import { createShareNoticeTable } from "@nuno/share";
import { createMarketCartTable } from "@nuno/market";
import {
  addGenerationRequestLeft,
  createGenerationRequestTable,
  createNotificationReadTable,
} from "@nuno/generation";

/** 기기 DB 판 순서. 각 컨텍스트가 낸 옮기기 단계에 여기서 판 번호를 붙인다. main 에 머지된 판은 고치지 않는다. */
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
];

export const VERSION_TABLE = "schema_migrations";
