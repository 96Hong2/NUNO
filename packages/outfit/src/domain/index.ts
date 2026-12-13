// outfit 도메인: 순수 타입과 함수만 둔다. 시각과 ID 는 인자로 받는다.
export {
  ADJUST_OFFSET,
  ADJUST_ROTATION,
  ADJUST_SCALE,
  adjustPiece,
  hasArrangement,
  isNoAdjust,
  layerEnds,
  moveLayer,
  NO_ADJUST,
  normalizeLayers,
  resetPiece,
  sameArrangement,
  type DrawnOnStage,
  type LayerMove,
} from "./adjust";
export { EMPTY_HISTORY, MAX_HISTORY, redo, remember, undo, type OutfitHistory } from "./history";
export { outfitTitle } from "./naming";
export {
  isWorn,
  layered,
  MAX_ACCESSORIES,
  OUTFIT_SLOTS,
  outfitDiff,
  refKey,
  sameOutfit,
  sameRef,
  slotLayer,
  slotOf,
  closetGarmentPiece,
  closetGarmentOnStage,
  toggleGarment,
  type AccessorySlot,
  type ClosetGarment,
  type GarmentRef,
  type Outfit,
  type OutfitCategory,
  type OutfitPiece,
  type OutfitSlot,
  type PieceAdjust,
} from "./outfit";
export {
  chooseWearStyle,
  readWearStyle,
  shownWearStyle,
  WEAR_STYLES,
  wearStylesFor,
  type WearStyle,
  type WearStyleChip,
} from "./wear-style";
export { MAX_RECENT, RECENT_OUTFITS_EMPTY, recordRecent, type RecentOutfit } from "./recent";
export { searchOutfits } from "./outfit-search";
export { firstFreeSlot, SAVED_SLOTS, savedOutfitTitle } from "./saved";
export {
  MAX_SUGGESTIONS,
  suggestGarments,
  suggestionPool,
  suggestInScope,
  type SuggestCandidate,
  type PoolCandidate,
  type SuggestResult,
  type SuggestScope,
} from "./suggest";
export {
  defaultOutfit,
  isSampleGarmentKey,
  ONBOARDING_SAMPLES,
  RECOMMENDED_LOOKS,
  SAMPLE_GARMENTS,
  samplePiece,
  todayLook,
  twinTodayLook,
  type RecommendedLook,
  type SampleGarment,
  type SampleGarmentKey,
  type SampleStage,
} from "./samples";
