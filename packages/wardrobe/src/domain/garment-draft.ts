import { isClosetKey, type ClosetKey } from "./closet";
import type { CutoutSource } from "./garment";
import {
  defaultGarmentName,
  isAccessorySpot,
  isGarmentCategory,
  isGarmentColor,
  isSeason,
  isSizeLabel,
  type AccessorySpot,
  type GarmentCategory,
  type GarmentColor,
  type Season,
  type SizeLabel,
} from "./garment-attributes";
import type { BrushStroke, Rect } from "./geometry";
import { DEFAULT_PLACEMENT, type Placement } from "./placement";

/** 「배경을 지웠어요」 와 「옷만 보이도록 잘라 주세요」 에서 손본 값. 그림에 굽기 전까지 이 값만 들고 다닌다. */
export interface GarmentEdits {
  /** 원본 사진 대비 남길 네모 */
  crop: Rect;
  /** 시계 방향 90도 단위 */
  rotation: 0 | 90 | 180 | 270;
  /** 「지우기」, 「되살리기」, 「붓으로 가리기」 자국. 원본 사진 비율 좌표다. */
  strokes: BrushStroke[];
}

export const NO_EDITS: GarmentEdits = {
  crop: { x: 0, y: 0, width: 1, height: 1 },
  rotation: 0,
  strokes: [],
};

/** 「어떤 옷인가요?」 와 「트윈에 맞춰 보세요」 입력 칸. 글자 칸은 적은 그대로 둔다. */
export interface DraftForm {
  category: GarmentCategory;
  color: GarmentColor;
  seasons: Season[];
  name: string;
  /** 사용자가 이름을 고쳤으면 true. 그 전까지는 색과 종류를 바꾸면 이름이 따라 바뀐다. */
  nameEdited: boolean;
  closet: ClosetKey;
  brand: string;
  price: string;
  link: string;
  sizeLabel: SizeLabel | null;
  measurements: Record<string, string>;
  placement: Placement;
  /** 「착용 위치」 칩. 2차 출시 범위에서 종류를 「액세서리」 로 고르면 「머리」 로 채운다. 그 전에는 null 이다 */
  accessorySpot: AccessorySpot | null;
}

/** 손보던 옷이 멈춘 화면. 자르기(사람이 든 사진), 2 / 4, 3 / 4, 4 / 4 */
export type GarmentDraftStep = "crop" | "cutout" | "info" | "fit";

const DRAFT_STEPS: readonly GarmentDraftStep[] = ["crop", "cutout", "info", "fit"];

/** 손보던 옷을 다시 열 때 그 단계까지 쌓을 화면 순서. 사람이 든 사진은 자르기 화면부터다 */
export function draftStepTrail(step: GarmentDraftStep, hadPerson: boolean): GarmentDraftStep[] {
  const trail = DRAFT_STEPS.slice(0, DRAFT_STEPS.indexOf(step) + 1);
  return hadPerson ? trail : trail.filter((item) => item !== "crop");
}

/** 초안에 남기는 사진 값. 파일 경로는 따로 두고 여기에는 넣지 않는다 */
export interface DraftPhoto {
  cutoutSource: CutoutSource;
  face: Rect | null;
  hadPerson: boolean;
  width: number;
  height: number;
  /**
   * 「배경을 지우지 못했어요」 에서 원본을 직접 손보기로 골랐는지.
   * 다시 열면 이 값이 true 일 때만 실패 화면을 건너뛴다. 「다시 시도」 로 사진 값을 새로 만들면 false 다.
   */
  originalChosen: boolean;
}

/** 저장해 둔 값을 읽어 되살린 초안 내용 */
export interface DraftContent {
  step: GarmentDraftStep;
  photo: DraftPhoto;
  edits: GarmentEdits;
  form: DraftForm | null;
}

const CUTOUT_SOURCES: readonly CutoutSource[] = ["vision", "fixture", "simple", "none"];

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isUnit = (value: unknown): value is number => isNumber(value) && value >= 0 && value <= 1;

function parseJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function readRect(value: unknown): Rect | null {
  if (!isObject(value)) return null;
  const { x, y, width, height } = value;
  if (!isUnit(x) || !isUnit(y) || !isUnit(width) || !isUnit(height)) return null;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

function readStroke(value: unknown): BrushStroke | null {
  if (!isObject(value)) return null;
  const { mode, radius, points } = value;
  if (mode !== "erase" && mode !== "restore" && mode !== "cover") return null;
  if (!isNumber(radius) || radius <= 0 || !Array.isArray(points)) return null;
  const read = points.filter(
    (point): point is { x: number; y: number } =>
      isObject(point) && isNumber(point.x) && isNumber(point.y),
  );
  if (read.length === 0) return null;
  return { mode, radius, points: read.map(({ x, y }) => ({ x, y })) };
}

function readEdits(value: unknown): GarmentEdits {
  if (!isObject(value)) return NO_EDITS;
  const rotation = [0, 90, 180, 270].includes(value.rotation as number)
    ? (value.rotation as GarmentEdits["rotation"])
    : 0;
  const strokes = Array.isArray(value.strokes)
    ? value.strokes.map(readStroke).filter((stroke): stroke is BrushStroke => stroke !== null)
    : [];
  return { crop: readRect(value.crop) ?? NO_EDITS.crop, rotation, strokes };
}

function readPhoto(value: unknown): DraftPhoto | null {
  if (!isObject(value)) return null;
  const { cutoutSource, width, height } = value;
  if (!CUTOUT_SOURCES.includes(cutoutSource as CutoutSource)) return null;
  if (!isNumber(width) || !isNumber(height) || width <= 0 || height <= 0) return null;
  const face = readRect(value.face);
  return {
    cutoutSource: cutoutSource as CutoutSource,
    face,
    // 얼굴 네모가 있으면 사람이 든 사진이다. 저장한 값이 어긋나도 얼굴 막힘을 풀지 않는다.
    hadPerson: value.hadPerson === true || face !== null,
    width,
    height,
    originalChosen: value.originalChosen === true,
  };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function readForm(value: unknown): DraftForm | null {
  if (!isObject(value)) return null;
  const category = isGarmentCategory(value.category) ? value.category : "top";
  const color = isGarmentColor(value.color) ? value.color : "black";
  const seasons = Array.isArray(value.seasons) ? value.seasons.filter(isSeason) : [];
  const measurements = isObject(value.measurements)
    ? Object.fromEntries(
        Object.entries(value.measurements).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        ),
      )
    : {};
  const placement = isObject(value.placement) ? value.placement : null;
  const name = text(value.name);
  return {
    category,
    color,
    seasons: [...new Set(seasons)],
    name: name === "" && value.nameEdited !== true ? defaultGarmentName(color, category) : name,
    nameEdited: value.nameEdited === true,
    closet: isClosetKey(value.closet) ? value.closet : "mine",
    brand: text(value.brand),
    price: text(value.price),
    link: text(value.link),
    sizeLabel: isSizeLabel(value.sizeLabel) ? value.sizeLabel : null,
    measurements,
    placement:
      placement && isNumber(placement.x) && isNumber(placement.y) && isNumber(placement.scale)
        ? { x: placement.x, y: placement.y, scale: placement.scale }
        : DEFAULT_PLACEMENT,
    accessorySpot: isAccessorySpot(value.accessorySpot) ? value.accessorySpot : null,
  };
}

/**
 * 기기에 남긴 초안 값(단계 글자와 JSON 셋)을 읽는다. 모르는 값은 버리고 기본값을 채운다.
 * 사진 값을 읽지 못하면 그림을 다시 그릴 수 없어 null 이다.
 * 단계가 4 / 4 인데 입력 값이 없으면 3 / 4 부터 연다. 사람이 든 사진이 아니면 자르기 단계를 건너뛴다.
 */
export function readDraftContent(stored: {
  step: string;
  photo: string;
  edits: string;
  form: string | null;
}): DraftContent | null {
  const photo = readPhoto(parseJson(stored.photo));
  if (!photo) return null;
  const form = readForm(parseJson(stored.form));
  let step: GarmentDraftStep = DRAFT_STEPS.includes(stored.step as GarmentDraftStep)
    ? (stored.step as GarmentDraftStep)
    : "cutout";
  if (step === "fit" && !form) step = "info";
  if (step === "crop" && !photo.hadPerson) step = "cutout";
  return { step, photo, edits: readEdits(parseJson(stored.edits)), form };
}
