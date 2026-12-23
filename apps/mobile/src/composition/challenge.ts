import { apiRequest } from "../adapters/api-client";
import { forgetSession, lastReadChallengeOn, mayReadFeed, rememberChallengeOn, sessionToken } from "./account";

// 이번 주 챌린지 카드, 「참여하기」 상태. 2차 출시 범위이고 로그인했고 피드 스위치가 켜졌을 때만 서버를 부른다.
// 참여 상태는 기기 DB 에 두지 않고 앱 실행 동안만 기억한다. 참여할 때의 세션 토큰과 함께 두어
// 로그아웃하거나 계정을 바꾸면 앞 계정의 참여가 이어지지 않는다.

export { lastReadChallengeOn };

export interface ChallengePhoto {
  postId: string;
  imageUrl: string;
}

export interface WeeklyChallenge {
  challengeId: string;
  title: string;
  weekStart: string;
  /** 나에게 사진으로 나올 수 있는 꼬리표 게시물을 올린 사람 수 */
  joinedCount: number;
  /** 최근 순 작은 사진, 최대 CHALLENGE_THUMBS 장 */
  posts: ChallengePhoto[];
}

export interface JoinedChallenge {
  challengeId: string;
  title: string;
}

/** 서버의 이번 주 챌린지. 읽지 못하면 undefined 이고, 그 주 챌린지가 없으면 null 이다 */
async function fetchCurrent(token: string): Promise<WeeklyChallenge | null | undefined> {
  const result = await apiRequest<{ challenge: WeeklyChallenge | null }>("/v1/challenges/current", { token });
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return undefined;
  }
  rememberChallengeOn(result.data.challenge !== null);
  return result.data.challenge;
}

/** 이번 주 챌린지. 피드가 닫혔거나 그 주 챌린지가 없으면 null 이고, 읽지 못하면 undefined 다 */
export async function loadCurrentChallenge(): Promise<WeeklyChallenge | null | undefined> {
  const token = await sessionToken();
  if (!token || !(await mayReadFeed())) return null;
  return fetchCurrent(token);
}

let joined: (JoinedChallenge & { token: string }) | null = null;

/** 「참여하기」. 로그인 전이면 기억하지 않는다 */
export async function joinChallenge(challenge: JoinedChallenge): Promise<void> {
  const token = await sessionToken();
  joined = token ? { challengeId: challenge.challengeId, title: challenge.title, token } : null;
}

/**
 * 지금 참여한 챌린지. 세션이 바뀌었거나 피드가 닫혔으면 null 이다.
 * 운영자가 챌린지를 내렸거나 주가 바뀌어 서버의 이번 주 챌린지와 다르면 참여를 풀고 null 을 돌려준다.
 * 서버를 읽지 못했을 때는 참여를 그대로 둔다. 올릴 때 서버가 끝난 챌린지를 다시 거른다.
 */
export async function joinedChallenge(): Promise<JoinedChallenge | null> {
  const current = joined;
  if (!current) return null;
  if ((await sessionToken()) !== current.token) {
    if (joined === current) joined = null;
    return null;
  }
  if (!(await mayReadFeed())) return null;
  const live = await fetchCurrent(current.token);
  if (live !== undefined && live?.challengeId !== current.challengeId) {
    if (joined === current) joined = null;
    return null;
  }
  return { challengeId: current.challengeId, title: current.title };
}

/** 참여 상태를 푼다. 게시물을 올렸거나 「앱 초기화」 를 했을 때 */
export function leaveChallenge(): void {
  joined = null;
}
