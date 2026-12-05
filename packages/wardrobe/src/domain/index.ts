// wardrobe 도메인: 순수 타입과 함수만 둔다. 시각과 ID 는 인자로 받는다.
export {
  CLOSET_LABELS,
  CLOSET_SLOT_LIMIT,
  CLOSET_SLOT_PACK,
  CLOSET_SLOT_PRICE_GOLD,
  closetFullTitle,
  closetHasRoom,
  closetSlotOfferView,
  closetSlotsAddedMessage,
  closetSlotsLabel,
  isClosetKey,
  saveButtonLabel,
  type ClosetKey,
  type ClosetSlotOfferRow,
  type ClosetSlotOfferView,
} from "./closet";
export {
  closetFilter,
  closetFilterCount,
  closetIdsInLook,
  countLooksByGarment,
  lookUseLabel,
  NO_CLOSET_FILTER,
  type ClosetFilter,
} from "./closet-filter";
export { pickGarmentColor } from "./dominant-color";
export {
  draftStepTrail,
  NO_EDITS,
  readDraftContent,
  type DraftContent,
  type DraftForm,
  type DraftPhoto,
  type GarmentDraftStep,
  type GarmentEdits,
} from "./garment-draft";
export {
  cleanMeasurementText,
  filterGarments,
  followGarmentName,
  linkHost,
  normalizeGarmentName,
  normalizeLinkUrl,
  parseMeasurements,
  parsePriceKrw,
  storedAccessorySpot,
  asksAccessorySpot,
  DEFAULT_ACCESSORY_SPOT,
  shownAccessorySpot,
  type CutoutSource,
  type Garment,
  type GarmentFilter,
  type GarmentMethod,
} from "./garment";
export {
  ACCESSORY_SPOTS,
  categoryLabel,
  colorLabel,
  defaultGarmentName,
  GARMENT_CATEGORIES,
  GARMENT_COLORS,
  isAccessorySpot,
  isGarmentCategory,
  isGarmentColor,
  isSeason,
  isSizeLabel,
  MEASUREMENT_FIELDS,
  type MeasurementField,
  SEASONS,
  SIZE_LABELS,
  type AccessorySpot,
  type GarmentCategory,
  type GarmentColor,
  type Season,
  type SizeLabel,
} from "./garment-attributes";
export { placeOnBody, type BodySpot } from "./body-spot";
export { fitLegs, legRuns, type AlphaGrid, type LegFit, type LegRun } from "./leg-fit";
export {
  searchGarments,
  SIMILAR_MAX,
  similarGarments,
  type SimilarCandidate,
} from "./garment-search";
export { faceStillVisible, type BrushStroke, type Rect } from "./geometry";
export {
  anchorOf,
  DEFAULT_PLACEMENT,
  nudgeScale,
  nudgeY,
  placeGarment,
  referenceBox,
  scalePercent,
  type GarmentAnchor,
  type Placement,
  type PosePoints,
} from "./placement";
