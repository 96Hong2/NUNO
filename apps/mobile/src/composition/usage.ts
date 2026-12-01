import {
  appOpenedEvent,
  firstEventAt,
  FIRST_OUTFIT_SECONDS_MAX,
  outfitSavedEvent,
  recordDeviceEvent,
  secondsBetween,
  uploadPendingEvents,
  type EventSender,
  type UsageEvent,
} from "@nuno/usage";
import { AppState } from "react-native";
import { apiRequest } from "../adapters/api-client";
import { exposeDevHook } from "../adapters/dev-hooks";
import { systemClock } from "../adapters/system-clock";
import { uuidGenerator } from "../adapters/uuid";
import { onAccountChange, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";

// 사용 이벤트: 늘 기기 표에 먼저 적고, 세션이 있을 때만 서버로 올린다.
// 가입 전과 로그아웃 상태에서는 서버를 부르지 않는다. 가입하면 쌓인 이벤트를 그때 올린다.
// 적기와 올리기가 실패해도 화면은 모른다. 던지지 않고, 기다리게 하지도 않는다.

const now = () => systemClock.now().toISOString();

/** 서버 `POST /v1/events`. 400 은 다시 보내도 받지 않아 버리고, 나머지 실패는 다음에 다시 보낸다 */
const sendToServer =
  (token: string): EventSender =>
  async (events) => {
    const result = await apiRequest("/v1/events", { method: "POST", token, body: { events } });
    if (result.ok) return "accepted";
    return result.status === 400 ? "dropped" : "retryLater";
  };

// 기기에 적는 중인 기록. 화면은 기다리지 않지만, e2e 는 새로고침 전에 이 기록이 끝나기를 기다린다.
const writes = new Set<Promise<void>>();

/**
 * 사용 이벤트를 적기 전에 기기를 읽는 일(코디의 옷장 칸 찾기 등)도 기다릴 기록에 넣는다.
 * 화면이 알림을 띄우기 전에 불러야 e2e 의 `nunoUsageSettled()` 가 그 일을 놓치지 않는다.
 */
export function trackUsageWork(work: Promise<void>): void {
  track(work);
}

function track(work: Promise<void>): void {
  const done = work.catch(() => undefined);
  writes.add(done);
  void done.then(() => writes.delete(done));
}

/** 지금 적는 중인 기록과 그 뒤 올리기가 모두 끝날 때까지 기다린다. 기다리는 동안 새로 생긴 기록도 기다린다 */
async function usageWritesSettled(): Promise<void> {
  while (writes.size > 0) await Promise.all([...writes]);
  await running;
}

// 웹 개발 빌드 시험 함수 `nunoUsageSettled()`. 아이폰 설치 파일과 출시 빌드에서는 걸지 않는다.
exposeDevHook("nunoUsageSettled", usageWritesSettled);

// 올리기는 한 번에 하나만 돈다. 겹쳐 부르면 앞 올리기가 끝난 뒤 한 번 더 돈다.
let running: Promise<void> | null = null;
let again = false;

async function uploadOnce(): Promise<void> {
  const token = await sessionToken();
  if (!token) return;
  const { db } = await getDeviceDb();
  await uploadPendingEvents(db, sendToServer(token), now);
}

/** 세션이 있으면 기기에 쌓인 이벤트를 서버로 올린다. 가입 전이면 아무것도 하지 않는다 */
export function syncUsageEvents(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await uploadOnce().catch(() => undefined);
    } while (again);
    running = null;
  })();
  return running;
}

// 가입하거나 계정을 바꾸면 기기에 쌓인 이벤트를 올린다. 로그아웃이면 세션이 없어 아무것도 하지 않는다.
onAccountChange(() => void syncUsageEvents());

/**
 * 이벤트를 기기에 적고, 세션이 있으면 바로 올린다. 화면은 기다리지 않는다.
 * `ref` 는 한 번만 적는 키에 붙는다(「이대로 입히기」 요청의 생성 요청 ID).
 */
export function recordUsage(event: UsageEvent, ref?: string): void {
  track(
    (async () => {
      const { db } = await getDeviceDb();
      await recordDeviceEvent(db, { id: uuidGenerator.next(), event, occurredAt: now(), ref });
      await syncUsageEvents();
    })(),
  );
}

/** 앱을 켤 때. 한국 날짜로 하루에 한 번만 적는다. 알림으로 연 것은 푸시를 붙이는 iOS 묶음에서 채운다 */
export function recordAppOpened(): void {
  recordUsage(appOpenedEvent(systemClock.now(), false));
}

// 백그라운드에서 돌아온 앱은 루트 화면이 다시 그려지지 않는다. 앞으로 올 때마다 앱 열기를 적고 쌓인 이벤트를 올린다.
// 같은 날 두 번째는 한 번만 적는 키가 막는다.
AppState.addEventListener("change", (state) => {
  if (state === "active") recordAppOpened();
});

/** 「이대로 입히기」 요청. 접수 응답으로 받았든 요청 ID 조회로 찾았든 생성 요청 하나에 한 번만 적는다 */
export function recordTryOnRequested(requestId: string, payWith: "trial" | "gold"): void {
  recordUsage({ name: "try_on_requested", props: { payWith } }, requestId);
}

/**
 * 「지금 코디 담기」 와 「이 칸에 덮어쓰기」. 담은 코디의 옷마다 「내 옷」, 「담은 옷」 칸을 넘긴다(기본 제공 옷은 null).
 * 이 기기의 첫 저장이면 첫 앱 열기부터 걸린 초를 「첫 코디 저장」 으로 한 번 더 적는다.
 */
export function recordOutfitSaved(closets: readonly ("mine" | "wanted" | null)[]): void {
  recordUsage(outfitSavedEvent(closets));
  track(
    (async () => {
      const { db } = await getDeviceDb();
      const firstOpen = await firstEventAt(db, "app_opened");
      if (!firstOpen) return;
      const seconds = secondsBetween(
        new Date(firstOpen),
        systemClock.now(),
        FIRST_OUTFIT_SECONDS_MAX,
      );
      recordUsage({ name: "first_outfit_saved", props: { seconds } });
    })(),
  );
}
