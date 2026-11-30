// usage 도메인: 서버로 올리는 사용 이벤트 여덟의 꼴과 한 번만 적는 규칙. 시각은 인자로 받는다.
export {
  abandonedStep,
  ADD_SECONDS_MAX,
  appOpenedEvent,
  FIRST_OUTFIT_SECONDS_MAX,
  onceKey,
  OUTFIT_COUNT_MAX,
  outfitSavedEvent,
  secondsBetween,
  UPLOAD_BATCH,
} from "./usage-event";
export type { UsageEvent, UsageEventName } from "./usage-event";
