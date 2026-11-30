import { toKstDateString } from "@nuno/clock";

// 서버 표 `events` 로 올리는 사용 이벤트 여덟. 단계 완료율, 7일 재요청, 7일 재방문을 집계하는 데 쓴다.
// 속성에는 수, 고른 값, 참거짓만 둔다. 옷 이름, 사진 경로, 생년월일 같은 자유 글자는 넣지 않는다.

export type UsageEvent =
  | { name: "birth_date_entered"; props: Record<string, never> }
  | { name: "twin_chosen"; props: { preset: string } }
  | { name: "garment_added"; props: { closet: "mine" | "wanted"; seconds: number } }
  | { name: "garment_add_abandoned"; props: { step: number } }
  | { name: "outfit_saved"; props: { mine: number; wanted: number } }
  | { name: "first_outfit_saved"; props: { seconds: number } }
  | { name: "try_on_requested"; props: { payWith: "trial" | "gold" } }
  | { name: "app_opened"; props: { date: string; fromNotification: boolean } };

export type UsageEventName = UsageEvent["name"];

/** 걸린 초의 상한. 서버도 같은 상한을 넘는 값을 받지 않는다 */
export const ADD_SECONDS_MAX = 24 * 60 * 60;
export const FIRST_OUTFIT_SECONDS_MAX = 10 * 365 * 24 * 60 * 60;
/** 코디 한 벌에서 세는 옷 수의 상한 */
export const OUTFIT_COUNT_MAX = 50;
/** 한 번에 올리는 이벤트 수. 서버의 요청당 상한과 같다 */
export const UPLOAD_BATCH = 100;

/** 두 시각 사이의 초. 시계가 거꾸로 가면 0, 상한을 넘으면 상한이다 */
export function secondsBetween(from: Date, to: Date, max: number): number {
  const seconds = Math.floor((to.getTime() - from.getTime()) / 1000);
  return Math.min(Math.max(seconds, 0), max);
}

/** 앱 열기. 날짜는 한국 날짜다 */
export function appOpenedEvent(now: Date, fromNotification: boolean): UsageEvent {
  return { name: "app_opened", props: { date: toKstDateString(now), fromNotification } };
}

/** 코디 저장. 기본 제공 옷은 두 칸 어디에도 세지 않는다 */
export function outfitSavedEvent(closets: readonly ("mine" | "wanted" | null)[]): UsageEvent {
  const count = (key: "mine" | "wanted") =>
    Math.min(closets.filter((closet) => closet === key).length, OUTFIT_COUNT_MAX);
  return { name: "outfit_saved", props: { mine: count("mine"), wanted: count("wanted") } };
}

/**
 * 옷 넣기를 그만둔 단계. 사진을 고르면 2 / 4 에서 시작하고, 누끼를 구워 넘기면 3 / 4,
 * 「어떤 옷인가요?」 를 적어 넘기면 4 / 4 에 닿는다. 닿은 가장 먼 단계를 그만둔 단계로 본다.
 */
export function abandonedStep(draft: { rendered: boolean; form: boolean }): number {
  if (draft.form) return 4;
  return draft.rendered ? 3 : 2;
}

/**
 * 기기에서 한 번만 적는 이벤트의 키. 앱 열기는 한국 날짜마다 한 번, 첫 코디 저장은 기기에서 한 번이다.
 * 「이대로 입히기」 요청은 생성 요청 ID(`ref`)마다 한 번이다. 접수 응답과 요청 ID 조회가 같은 요청을 두 번 세지 않게 한다.
 * 나머지는 null 이라 일어날 때마다 적는다.
 */
export function onceKey(event: UsageEvent, ref?: string): string | null {
  if (event.name === "app_opened") return `app_opened:${event.props.date}`;
  if (event.name === "first_outfit_saved") return "first_outfit_saved";
  if (event.name === "try_on_requested" && ref) return `try_on_requested:${ref}`;
  return null;
}
