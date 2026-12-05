// 홈 화면 룩: 룩북에서 고른 룩 하나를 홈 무대에 흰 배경으로 보인다. 고르지 않았으면 대표 트윈의 기본 코디다.

export const HOME_LOOK_LABEL = "홈 화면 룩";
export const HOME_LOOK_CHANGE = "다른 룩으로 바꾸기";
export const HOME_LOOK_PICKER_GUIDE = "홈 화면 무대에 보일 룩을 골라요. 배경은 흰색으로 보여요";
export const HOME_LOOK_SET = "홈 화면 룩으로 설정";
export const HOME_LOOK_BADGE = "홈 화면";
export const HOME_LOOK_CHANGED_MESSAGE = "홈 화면 룩을 바꿨어요";
export const HOME_LOOK_SET_MESSAGE = "홈 화면 룩으로 설정했어요. 홈 무대에 이 룩이 보여요";
/** 홈 화면 룩을 고르지 않았을 때 카드 제목과 시트 첫 칸 */
export const HOME_LOOK_DEFAULT_TITLE = "기본 코디";

/** 서버 완성 룩 키의 앞말. 같은 결과가 여러 룩북 줄로 들어도 홈 화면 룩은 결과 하나다 */
const SERVER_PREFIX = "r:";

/** 홈 화면 룩 키. 서버 완성 룩은 `r:<결과 ID>`, 기기 저장 룩은 그 룩의 키(`device:<룩 ID>`) 그대로다 */
export function homeLookKey(
  look: { kind: "server"; resultId: string } | { kind: "device"; key: string },
): string {
  return look.kind === "server" ? `${SERVER_PREFIX}${look.resultId}` : look.key;
}

/** 서버 완성 룩을 가리키는 키인지. 서버를 읽지 못했을 때 풀지 않을 키다 */
export function isServerHomeLookKey(key: string): boolean {
  return key.startsWith(SERVER_PREFIX);
}

/** 홈 화면 룩과 맞는 첫 룩 하나만 맨 앞으로 옮긴다. 나머지 순서는 그대로다 */
export function homeLookFirst<T>(
  looks: readonly T[],
  keyOf: (look: T) => string,
  key: string | null,
): T[] {
  const at = key === null ? -1 : looks.findIndex((look) => keyOf(look) === key);
  if (at <= 0) return [...looks];
  return [looks[at] as T, ...looks.slice(0, at), ...looks.slice(at + 1)];
}

/** 기기에 저장한 홈 화면 룩 값 */
export interface SavedHomeLook {
  lookKey: string;
  /** 고른 때의 대표 트윈 */
  repTwin: string;
  /** 오린 그림의 앱 문서 폴더 안 경로. 오리기 전이거나 못 오렸으면 null */
  cutoutPath: string | null;
}

export type HomeLookState<T> =
  | { state: "none" }
  | { state: "found"; look: T }
  /** 룩이 사라졌거나 대표 트윈이 바뀌었다. 저장 값과 오린 그림을 지운다 */
  | { state: "released" }
  /** 서버 룩을 읽지 못했다. 저장 값을 지키고 오린 그림이 있으면 그것을 보인다 */
  | { state: "unread" };

/**
 * 저장한 홈 화면 룩을 지금 룩 목록에서 찾는다.
 * serverRead 는 서버 룩을 다 읽었는지다. 가입 전이나 서버 없는 빌드는 서버 룩이 원래 없으므로 참이다.
 */
export function resolveHomeLook<T>(
  saved: SavedHomeLook | null,
  looks: readonly T[],
  keyOf: (look: T) => string,
  currentTwin: string,
  serverRead: boolean,
): HomeLookState<T> {
  if (saved === null) return { state: "none" };
  if (saved.repTwin !== currentTwin) return { state: "released" };
  const look = looks.find((item) => keyOf(item) === saved.lookKey);
  if (look !== undefined) return { state: "found", look };
  if (!serverRead && isServerHomeLookKey(saved.lookKey)) return { state: "unread" };
  return { state: "released" };
}
