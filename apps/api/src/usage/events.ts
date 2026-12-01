import { UUID } from "../generation/routes.ts";

// 앱이 올리는 사용 이벤트의 본문 검사. 이름과 속성 칸을 이벤트마다 정해 두고, 정하지 않은 칸은 받지 않는다.
// 속성에는 수, 고른 값, 참거짓, 날짜만 받는다. 옷 이름, 사진 경로 같은 자유 글자가 서버에 들어오지 않게 한다.

/** 한 요청에 받는 이벤트 수. 앱은 이 수만큼씩 나눠 올린다 */
export const EVENTS_PER_REQUEST = 100;
/** 한 사용자가 24시간에 새로 넣을 수 있는 이벤트 수. 넘으면 429 event_limit 이다 */
export const EVENTS_PER_DAY = 1000;

const ADD_SECONDS_MAX = 24 * 60 * 60;
const FIRST_OUTFIT_SECONDS_MAX = 10 * 365 * 24 * 60 * 60;
const OUTFIT_COUNT_MAX = 50;
const PRESET_TWINS = ["yuna", "harin", "serin", "moa", "lulu", "noel"];
const KST_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

type Check = (value: unknown) => boolean;

const int =
  (min: number, max: number): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const oneOf =
  (...values: string[]): Check =>
  (value) =>
    typeof value === "string" && values.includes(value);
const bool: Check = (value) => typeof value === "boolean";
const kstDate: Check = (value) =>
  typeof value === "string" && KST_DATE.test(value) && !Number.isNaN(Date.parse(value));

/** 이벤트 이름마다 받는 속성 칸과 그 값의 검사 */
const PROPS: Record<string, Record<string, Check>> = {
  birth_date_entered: {},
  twin_chosen: { preset: oneOf(...PRESET_TWINS) },
  garment_added: { closet: oneOf("mine", "wanted"), seconds: int(0, ADD_SECONDS_MAX) },
  garment_add_abandoned: { step: int(1, 4) },
  outfit_saved: { mine: int(0, OUTFIT_COUNT_MAX), wanted: int(0, OUTFIT_COUNT_MAX) },
  first_outfit_saved: { seconds: int(0, FIRST_OUTFIT_SECONDS_MAX) },
  try_on_requested: { payWith: oneOf("trial", "gold") },
  app_opened: { date: kstDate, fromNotification: bool },
};

export interface UsageEventInput {
  id: string;
  name: string;
  props: Record<string, unknown>;
  occurredAt: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function propsValid(name: string, props: unknown): props is Record<string, unknown> {
  const shape = PROPS[name];
  if (!shape || !isObject(props)) return false;
  const keys = Object.keys(props);
  return (
    keys.length === Object.keys(shape).length &&
    keys.every((key) => Object.hasOwn(shape, key) && shape[key]?.(props[key]) === true)
  );
}

/**
 * 본문 `{ events: [...] }` 을 검사한다. 하나라도 틀리면 null 이다.
 * 일어난 시각이 받은 시각보다 뒤면 받은 시각으로 적는다. 기기 시계가 앞서 가도 묶음을 버리지 않게 한다.
 */
export function parseEvents(body: Record<string, unknown>, now: Date): UsageEventInput[] | null {
  const list = body.events;
  if (!Array.isArray(list) || list.length === 0 || list.length > EVENTS_PER_REQUEST) return null;
  if (Object.keys(body).length !== 1) return null;
  const parsed: UsageEventInput[] = [];
  for (const item of list) {
    if (!isObject(item) || Object.keys(item).length !== 4) return null;
    const { id, name, props, occurredAt } = item;
    if (typeof id !== "string" || !UUID.test(id)) return null;
    if (typeof name !== "string" || !propsValid(name, props)) return null;
    if (typeof occurredAt !== "string" || !ISO_TIME.test(occurredAt)) return null;
    const at = Date.parse(occurredAt);
    if (Number.isNaN(at)) return null;
    parsed.push({
      id: id.toLowerCase(),
      name,
      props,
      occurredAt: new Date(Math.min(at, now.getTime())).toISOString(),
    });
  }
  return parsed;
}
