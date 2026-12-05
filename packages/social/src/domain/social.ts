/** 팔로워, 팔로잉 목록 한 번에 받는 줄 수. 서버 `FOLLOW_LIST_LIMIT` 와 같다 */
export const FOLLOW_LIST_LIMIT = 100;

/** 닉네임 묶음 주소에 한 번에 보내는 사용자 수. 서버 `NICKNAME_BATCH_LIMIT` 와 같다 */
export const NICKNAME_BATCH_LIMIT = 100;

/** 닫힌 프로필, 없는 사용자, 스위치 꺼짐, 1차 출시 범위에서 남의 프로필 화면이 띄우는 글 */
export const UNVIEWABLE_PROFILE = "볼 수 없는 프로필이에요";

/** 남의 룩 입은 옷 시트에서 주인이 직접 등록한 옷 줄의 안내 */
export const DIRECT_ITEM_NOTE = "직접 등록한 옷이라 입혀 볼 수 없어요";

/** 입힐 견본 옷이 하나도 없는 룩의 「트윈에 입혀 보기」 알림 */
export const TRY_ON_DIRECT_ONLY = "이 룩은 직접 등록한 옷이라 트윈에 입혀 볼 수 없어요";

export const FOLLOW_FAILED = "팔로우하지 못했어요. 다시 시도해 주세요";

/** 「프로필 편집」, 「내 해시태그」 저장 뒤 공개 프로필 올리기가 실패했을 때 */
export const PUBLIC_PROFILE_FAILED = "공개 프로필에 반영하지 못했어요. 다시 저장해 주세요";

const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** 팔로워, 팔로잉 수 글자. 만 아래는 `9,400`, 만부터는 소수 첫째 자리까지 버림해 `4.2만` 이다 */
export function formatFollowCount(count: number): string {
  const n = Math.max(0, Math.floor(count));
  if (n < 10_000) return withCommas(n);
  const tenths = Math.floor(n / 1_000);
  const whole = Math.floor(tenths / 10);
  const rest = tenths % 10;
  return rest === 0 ? `${withCommas(whole)}만` : `${withCommas(whole)}.${rest}만`;
}

export interface FollowState {
  following: boolean;
  followerCount: number;
}

/** 「팔로우」, 「팔로잉」 단추를 누른 직후 화면 값. 서버가 실패하면 앞 값으로 되돌린다 */
export function toggleFollow(state: FollowState): FollowState {
  return state.following
    ? { following: false, followerCount: Math.max(0, state.followerCount - 1) }
    : { following: true, followerCount: state.followerCount + 1 };
}

export function followButtonLabel(following: boolean): "팔로잉" | "팔로우" {
  return following ? "팔로잉" : "팔로우";
}

/** 팔로워 목록 줄의 둘째 줄 */
export function followRowLine(row: { followsMe: boolean; followerCount: number }): string {
  const count = `팔로워 ${formatFollowCount(row.followerCount)}명`;
  return row.followsMe ? `나를 팔로우해요. ${count}` : count;
}

export type FollowListKind = "followers" | "following";

/** 검색 전 빈 목록 글. 와이어프레임에 없는 자리라 업무 화면 말로 썼다 */
export function emptyFollowText(kind: FollowListKind, searching: boolean): string {
  if (searching) return "찾는 이름이 없어요";
  return kind === "followers" ? "아직 팔로워가 없어요" : "아직 팔로잉한 사람이 없어요";
}

/** 대표 룩, 룩북 쪽 넘기기. 끝에서 다음은 처음, 처음에서 앞은 끝이다 */
export function stepPage(index: number, count: number, direction: 1 | -1): number {
  if (count <= 0) return 0;
  return (((index + direction) % count) + count) % count;
}

/** 남의 룩 입은 옷 한 벌. 견본 옷만 ID(`s:<키>`)가 있고, 주인이 직접 등록한 옷은 direct 다 */
export interface PublicWornItem {
  id: string | null;
  name: string;
  category: string | null;
  direct: boolean;
}

/** 입혀 볼 수 있는 견본 옷 키와 빼야 하는 직접 등록 옷 수 */
export function splitWornItems(items: readonly PublicWornItem[]): {
  sampleKeys: string[];
  directCount: number;
} {
  const sampleKeys: string[] = [];
  let directCount = 0;
  for (const item of items) {
    if (!item.direct && item.id?.startsWith("s:")) sampleKeys.push(item.id.slice(2));
    else directCount += 1;
  }
  return { sampleKeys, directCount };
}

/** 넓은 「트윈에 입혀 보기」 뒤 「코디」 무대 알림. 직접 등록한 옷을 뺐으면 그 수를 덧붙인다 */
export function tryOnMessage(ownerName: string, directCount: number): string {
  const base = `${ownerName}의 룩으로 바꿨어요`;
  return directCount > 0 ? `${base}. 직접 등록한 옷 ${directCount}벌은 빼고 입혔어요` : base;
}

export function featuredHeader(ownerName: string): string {
  return `${ownerName}의 대표 룩`;
}
