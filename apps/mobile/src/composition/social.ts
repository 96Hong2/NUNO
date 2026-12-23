import { readProfile, readProfileDetails } from "@nuno/profile";
import { isSampleGarmentKey, SAMPLE_GARMENTS, samplePiece } from "@nuno/outfit";
import {
  FOLLOW_LIST_LIMIT,
  splitWornItems,
  tryOnMessage,
  type FollowListKind,
  type PublicWornItem,
} from "@nuno/social";
import { listClosetSampleKeys } from "@nuno/wardrobe";
import { apiRequest } from "../adapters/api-client";
import { canUseProfileFollow, forgetSession, mayReadProfile, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { changeOutfit, leaveOutfitNotice, showTwinOnStage, wearSamples } from "./outfit";
import { UNNAMED_USER } from "./safety";
import { loadCurrentTwin } from "./twin";

// 남의 프로필, 팔로우, 팔로워 목록, 남의 대표 룩 「트윈에 입혀 보기」, 공개 프로필 값 올리기.
// 모두 2차 출시 범위이고 서버 스위치 profile_follow 가 켜졌을 때만 서버를 부른다.

export { canUseProfileFollow, FOLLOW_LIST_LIMIT };

/** 남의 룩 한 장. 그림은 결과 서명 주소라 화면에 다시 들어올 때마다 다시 받는다 */
export interface PublicLook {
  lookId?: string;
  resultId: string;
  imageUrl: string;
  wornItems: PublicWornItem[];
}

export interface PublicLookbook {
  lookbookId: string;
  title: string;
  looks: PublicLook[];
}

export interface UserProfile {
  userId: string;
  /** 화면에 쓰는 이름. 서버 이름이 없으면 「이름을 정하지 않은 사용자」 */
  name: string;
  bio: string | null;
  links: string[];
  styleTags: string[];
  followerCount: number;
  followingCount: number;
  following: boolean;
  followsMe: boolean;
  featured: PublicLook[];
  lookbooks: PublicLookbook[];
}

export type UserProfileLoad =
  | { kind: "ready"; profile: UserProfile }
  | { kind: "me" }
  | { kind: "closed" }
  | { kind: "signed_out" }
  | { kind: "failed" };

interface ProfileBody extends Omit<UserProfile, "name"> {
  isMe: boolean;
  nickname: string | null;
}

/**
 * 남의 프로필. 1차 출시 범위, 스위치 꺼짐, 닫힌 프로필, 없는 사용자는 모두 closed 다(까닭을 알리지 않는다).
 * 내 프로필이면 me 다. 화면은 마이로 옮긴다.
 */
export async function loadUserProfile(userId: string): Promise<UserProfileLoad> {
  const token = await sessionToken();
  if (!token) return { kind: "signed_out" };
  const open = await mayReadProfile();
  if (!open) return { kind: open === null ? "failed" : "closed" };
  const result = await apiRequest<ProfileBody>(`/v1/users/${encodeURIComponent(userId)}/profile`, {
    token,
  });
  if (result.ok) {
    if (result.data.isMe) return { kind: "me" };
    const data = result.data;
    return {
      kind: "ready",
      profile: {
        userId: data.userId,
        name: data.nickname ?? UNNAMED_USER,
        bio: data.bio,
        links: data.links,
        styleTags: data.styleTags,
        followerCount: data.followerCount,
        followingCount: data.followingCount,
        following: data.following,
        followsMe: data.followsMe,
        featured: data.featured,
        lookbooks: data.lookbooks,
      },
    };
  }
  if (result.status === 401) {
    await forgetSession();
    return { kind: "signed_out" };
  }
  if (result.status === 404 || result.status === 503) return { kind: "closed" };
  return { kind: "failed" };
}

/** 「팔로우」 와 「팔로잉」. 서버가 받으면 true 다 */
export async function setFollowing(userId: string, on: boolean): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest(`/v1/users/${encodeURIComponent(userId)}/follow`, {
    method: on ? "PUT" : "DELETE",
    token,
  });
  if (!result.ok && result.status === 401) await forgetSession();
  return result.ok;
}

export interface FollowRow {
  userId: string;
  name: string;
  followerCount: number;
  following: boolean;
  followsMe: boolean;
  isMe: boolean;
}

/** 팔로워, 팔로잉 목록. 닫혔거나 읽지 못하면 null 이다 */
export async function loadFollowList(
  userId: string,
  kind: FollowListKind,
  query: string,
): Promise<FollowRow[] | null> {
  const token = await sessionToken();
  if (!token || !(await mayReadProfile())) return null;
  const q = query.trim();
  const result = await apiRequest<{ users: (Omit<FollowRow, "name"> & { nickname: string | null })[] }>(
    `/v1/users/${encodeURIComponent(userId)}/${kind}${q ? `?q=${encodeURIComponent(q)}` : ""}`,
    { token },
  );
  if (!result.ok) {
    if (result.status === 401) await forgetSession();
    return null;
  }
  return result.data.users.map(({ nickname, ...row }) => ({ ...row, name: nickname ?? UNNAMED_USER }));
}

export type PublicProfileUpload = "sent" | "skipped" | "failed";

/**
 * 「프로필 편집」, 「내 해시태그」 저장 뒤 기기의 소개, 링크, 해시태그를 공개 프로필 값으로 올린다.
 * 로그인 전이거나 2차 출시 범위가 아니거나 스위치가 꺼졌으면 올리지 않는다. 마이를 열 때는 부르지 않는다.
 */
export async function uploadPublicProfile(): Promise<PublicProfileUpload> {
  const token = await sessionToken();
  if (!token || !(await canUseProfileFollow())) return "skipped";
  const { db } = await getDeviceDb();
  const [profile, details] = await Promise.all([readProfile(db), readProfileDetails(db)]);
  const result = await apiRequest("/v1/me/public-profile", {
    method: "PUT",
    token,
    body: { bio: details.bio, links: details.profileLinks, styleTags: profile.styleTags },
  });
  if (result.ok) return "sent";
  if (result.status === 401) await forgetSession();
  return "failed";
}

/** 남의 룩 입은 옷 시트 한 줄. 직접 등록한 옷은 견본 키가 없다 */
export interface PublicWornRow {
  key: string;
  sampleKey: string | null;
  name: string;
  category: string | null;
  inCloset: boolean;
}

/** 시트 줄로 읽는다. 「옷장에 있음」 은 내 옷장에 그 견본 옷이 있을 때만이다 */
export async function loadPublicWornRows(items: readonly PublicWornItem[]): Promise<PublicWornRow[]> {
  const { db } = await getDeviceDb();
  const inCloset = new Set(await listClosetSampleKeys(db));
  return items.map((item, index) => {
    const sampleKey = !item.direct && item.id?.startsWith("s:") ? item.id.slice(2) : null;
    const known = sampleKey !== null && isSampleGarmentKey(sampleKey);
    return {
      key: known ? `s:${sampleKey}` : `d:${index}`,
      sampleKey: known ? sampleKey : null,
      name: item.name,
      category: known ? SAMPLE_GARMENTS[sampleKey].category : item.category,
      inCloset: known && inCloset.has(sampleKey),
    };
  });
}

export type TryOnOutcome = "changed" | "same" | "direct_only";

/**
 * 남의 대표 룩 넓은 「트윈에 입혀 보기」: 대표 트윈의 코디 전체를 그 룩의 견본 옷으로 바꾸고,
 * 「코디」 무대가 띄울 알림과 「되돌리기」 를 남긴다. 직접 등록한 옷은 내 휴대폰에 없어 뺀다.
 * 견본 옷이 이미 그대로 입혀져 있으면 same 이고 알림을 남기지 않는다(홈 추천 코디와 같다).
 * 알림 문구는 messageOf 가 정한다. 없으면 「<이름>의 룩으로 바꿨어요」 다(게시물 상세는 내 게시물에 제목을 쓴다).
 */
export async function tryOnPublicLook(
  ownerName: string,
  items: readonly PublicWornItem[],
  messageOf: (directCount: number) => string = (directCount) => tryOnMessage(ownerName, directCount),
): Promise<TryOnOutcome> {
  const { sampleKeys, directCount } = splitWornItems(items);
  const keys = sampleKeys.filter(isSampleGarmentKey);
  if (keys.length === 0) return "direct_only";
  // 대표 트윈에 입히고, 「코디」 무대도 대표 트윈으로 연다.
  const twinKey = await loadCurrentTwin();
  showTwinOnStage(null);
  const before = await changeOutfit(
    keys.map((key) => samplePiece(key)),
    { on: twinKey },
  );
  if (!before) return "same";
  leaveOutfitNotice({ message: messageOf(directCount), before, twinKey });
  return "changed";
}

/** 입은 옷 시트의 「트윈에 입혀 보기 N」: 고른 견본 옷만 지금 코디 위에 얹는다. 입힌 벌 수를 돌려준다 */
export async function wearPickedSamples(keys: readonly string[]): Promise<number> {
  const sampleKeys = keys.flatMap((key) => (key.startsWith("s:") ? [key.slice(2)] : []));
  if (sampleKeys.length === 0) return 0;
  showTwinOnStage(null);
  await wearSamples(sampleKeys, await loadCurrentTwin());
  return sampleKeys.length;
}
