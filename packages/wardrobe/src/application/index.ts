// wardrobe 유스케이스와 저장소 함수. 그림 파일은 앱 composition 이 어댑터로 다룬다.
export {
  addGarmentAccessorySpot,
  addGarmentSampleKey,
  countCloset,
  createGarmentTables,
  deleteGarment,
  forgetStoredOriginal,
  insertGarment,
  listCloset,
  listGarmentIds,
  listClosetSampleGarments,
  listClosetSampleKeys,
  listGarmentsWithPerson,
  listRecentGarments,
  listStoredOriginals,
  moveGarments,
  readGarment,
  readGarmentMethod,
  setFavorite,
  updateGarmentFit,
  type ClosetCounts,
  type GarmentFit,
  type NewGarment,
} from "./garment-store";
export {
  createGarmentDraftTable,
  deleteGarmentDraft,
  listGarmentDraftIds,
  listGarmentDrafts,
  saveGarmentDraft,
  type GarmentDraftRow,
} from "./garment-draft-store";
export {
  type GarmentMedia,
  type PreparedPhoto,
  type RenderedGarment,
  type StoredGarmentFiles,
} from "./garment-media";
