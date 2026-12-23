import {
  CONSENT_TEXT_VERSION,
  deleteAllGenerationRequests,
  deleteAllNotificationReads,
} from "@nuno/generation";
import {
  deletionRecordState,
  parseDeletionRecord,
  provisionalDeletionRecord,
  serializeDeletionRecord,
  type DeletionRequestOutcome,
  type SignInOutcome,
} from "@nuno/safety";
import { toKstDateString } from "@nuno/clock";
import { clearHomeLook } from "@nuno/lookbook";
import { defaultProfileVisibility, readProfile, type ProfileVisibility } from "@nuno/profile";
import { Platform } from "react-native";
import { apiRequest, hasApiServer } from "../adapters/api-client";
import { garmentMedia } from "../adapters/garment-media";
import { lookCutout } from "../adapters/look-cutout";
import { sessionStore } from "../adapters/session-store";
import { socialSignIn, type SocialProvider } from "../adapters/social-signup";
import { systemClock } from "../adapters/system-clock";
import { deviceInstallMarker, getDeviceDb, resetDeviceStorage } from "./device-db";

// 서버 계정: 로그인과 로그아웃, 나(me), 동의, 골드 요약. 세션 토큰은 어댑터가 기기 보안 저장소에 둔다.
// 화면은 서버 값을 들고 있다가 onAccountChange 로 다시 읽는다(로그아웃하면 비운다).

const CONSENT_KIND = "generation_transfer";

export interface ConsentState {
  agreed: boolean;
  /** 철회하지 않은 마지막 동의의 문구 판. 동의한 적이 없으면 null */
  textVersion: number | null;
  currentVersion: number;
}

export interface GoldEntry {
  at: string;
  label: string;
  amount: number;
}

export interface GoldSummary {
  trialCount: number;
  /** 무료 장이 남았고 오늘 무료 접수가 하루 한도 아래다. 거짓이면 무대 단추가 골드 흐름으로 간다 */
  trialUsableToday: boolean;
  balance: number;
  entries: GoldEntry[];
}

export interface AccountState {
  /** 빌드에 서버 주소가 있다 */
  server: boolean;
  /** 서버 주소가 있고 generate_look 스위치가 켜져 있다 */
  generateOn: boolean;
  /** 서버 주소가 있고 charge_gold 스위치가 켜져 있고 이 빌드에 결제 창이 있다. 거짓이면 충전 버튼을 숨긴다 */
  chargeOn: boolean;
  /** 서버 주소가 있고 create_share_link 스위치가 켜져 있다. 거짓이면 「공유 링크 만들기」 를 누를 수 없다 */
  shareOn: boolean;
  /** 서버 주소가 있고 lookbook_visibility 스위치가 켜져 있다. 거짓이면 공개 범위, 대표 룩, 설정 「공개 범위」 를 숨긴다 */
  lookbookVisibilityOn: boolean;
  /** 서버 주소가 있는데 기능 스위치를 읽지 못했다(서버에 닿지 못함 등). 무대는 「서버 연결 확인」 단추를 보인다 */
  switchesUnread: boolean;
  signedIn: boolean;
  /** 로그인했는데 null 이면 읽지 못한 것이다. 동의하지 않은 것으로 보지 않는다 */
  consent: ConsentState | null;
  /** 로그인했는데 null 이면 읽지 못한 것이다 */
  gold: GoldSummary | null;
}

const SIGNED_OUT: AccountState = {
  server: false,
  generateOn: false,
  chargeOn: false,
  shareOn: false,
  lookbookVisibilityOn: false,
  switchesUnread: false,
  signedIn: false,
  consent: null,
  gold: null,
};

const listeners = new Set<() => void>();

/** 이 앱 실행에서 마지막으로 읽은 계정 값. 로그인, 골드, 스위치가 바뀌면 비운다 */
let lastAccount: AccountState | null = null;
/** 계정이 바뀔 때마다 하나 는다. 바뀌기 전에 보낸 읽기가 늦게 끝나 앞 계정 값을 남기지 않게 한다 */
let accountTurn = 0;

/** 설정과 「내 골드」 가 서버를 기다리는 동안 먼저 그릴 계정 값. 읽은 적이 없거나 그 뒤 바뀌었으면 null 이다 */
export function lastReadAccount(): AccountState | null {
  return lastAccount;
}

export function onAccountChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function accountChanged(): void {
  accountTurn += 1;
  lastAccount = null;
  for (const listener of listeners) listener();
}

/** 골드나 스위치가 바뀌었다(충전, 복원, 충전 스위치 꺼짐). 계정 값을 들고 있는 화면이 다시 읽는다 */
export function notifyAccountChanged(): void {
  accountChanged();
}

/** 세션 토큰. 없으면 가입 전이다. */
export function sessionToken(): Promise<string | null> {
  return sessionStore.read().catch(() => null);
}

/**
 * 서버가 토큰을 받지 않으면(만료, 철회) 기기 토큰을 지워 가입 전으로 돌린다.
 * 다음 로그인이 다른 계정일 수 있어 읽은 알림 표시와 홈 화면 룩도 지운다.
 */
export async function forgetSession(): Promise<void> {
  await sessionStore.clear().catch(() => undefined);
  await getDeviceDb()
    .then(async ({ db }) => {
      await deleteAllNotificationReads(db);
      await clearHomeLook(db);
    })
    .catch(() => undefined);
  lookCutout.removeAll();
  accountChanged();
}

interface Switches {
  generateOn: boolean;
  chargeOn: boolean;
  shareOn: boolean;
  /** 꾸민 트윈 정면 사진 올리기. 꺼져 있으면 「이대로 입히기」 는 프리셋 기본 사진 판 1 을 보낸다 */
  twinUploadOn: boolean;
  /** 트윈 마켓(2차 출시). 꺼져 있으면 「트윈」 칸의 「트윈 마켓」 카드를 숨긴다 */
  twinMarketOn: boolean;
  lookbookVisibilityOn: boolean;
  /** 남의 프로필과 팔로우(2차 출시). 꺼져 있으면 받는 화면 만든 사람 줄과 남의 프로필을 닫는다 */
  profileFollowOn: boolean;
  /** 홈 피드와 게시물(2차 출시). 서버 판 34 와 같이 feed_posts 와 프로필이 열리는 두 스위치가 모두 켜져야 한다 */
  feedPostsOn: boolean;
  /** 찜 탭과 하트(2차 출시). 트윈 마켓 상품 찜은 twinMarketOn 도 켜져 있어야 한다 */
  wishlistOn: boolean;
  /** 출시 범위 스위치 release_scope_2. 켜져 있으면 2차 출시 화면을 보인다. 못 읽으면 마지막으로 읽은 값이다 */
  releaseScope: ReleaseScope;
  /** 스위치 목록을 받지 못했다. 이때 출시 범위와 화면을 보일지만 정하는 값(ShownScreens) 밖의 값은 모두 거짓이다 */
  switchesUnread: boolean;
}

/**
 * 출시 범위. 「first」 는 1차 출시 화면만, 「second」 는 2차 출시 화면까지 보인다.
 * 화면만 가린다. 2차 기능의 서버 검사는 그 기능의 스위치가 따로 맡는다.
 */
export type ReleaseScope = "first" | "second";

/**
 * 이 앱 실행에서 마지막으로 읽은 출시 범위. 화면이 열릴 때 이 값으로 그려 칸이 깜빡이지 않게 한다.
 * 아직 한 번도 읽지 못했으면 null 이다. 한 번 읽은 뒤에는 읽기가 실패해도 1차 출시로 되돌리지 않는다.
 * 잠깐 끊긴 망 때문에 2차 출시의 액세서리가 착용 위치 없이 저장되지 않게 하려는 것이다.
 */
let lastReleaseScope: ReleaseScope | null = null;

type ShownScreens = Pick<Switches, "twinMarketOn" | "lookbookVisibilityOn" | "profileFollowOn">;

/**
 * 이 앱 실행에서 마지막으로 읽은, 화면을 보일지만 정하는 스위치. 출시 범위처럼 읽기가 실패하면 이 값을 쓴다.
 * 잠깐 끊긴 망 때문에 「마켓」 버튼이나 「공개 범위」 줄이 사라지지 않게 한다. 꺼진 기능의 요청은 서버가 거절한다.
 */
let lastShownScreens: ShownScreens = {
  twinMarketOn: false,
  lookbookVisibilityOn: false,
  profileFollowOn: false,
};

/**
 * 계정 값 읽기(기능 스위치, 계정, 골드)를 기다리는 한도. 서버에 닿지 못하는 망에서도
 * 이 안에 「서버 연결 확인」 단추가 나오고, 단추를 눌렀을 때 진행 표시도 이만큼만 돈다.
 */
const ACCOUNT_READ_TIMEOUT_MS = 8_000;

/**
 * 화면을 열 때 탭, 홈, 피드, 알림이 저마다 스위치를 묻는다. 답을 기다리는 요청이 있으면 새로 보내지 않고 그 답을 같이 쓴다.
 * 아이폰은 한 서버에 요청을 여섯 개까지만 함께 보내, 같은 요청이 줄을 채우면 피드가 그 뒤에서 기다린다.
 * 함께 기다리던 답이 금방 끊겼으면 저마다 다시 묻는다. 한 번 끊긴 것으로 여러 화면이 함께 닫히지 않게 한다.
 * 보낸 지 오래된 요청에는 붙지 않는다. 망이 끊겨 멈춘 요청을 「서버 연결 확인」 이 다시 기다리지 않게 한다.
 */
const SWITCHES_JOIN_MS = 2_000;
let switchesRead: { sentAt: number; answer: Promise<Switches> } | null = null;

function loadSwitches(): Promise<Switches> {
  const fresh = (sentAt: number) => systemClock.now().getTime() - sentAt < SWITCHES_JOIN_MS;
  const joined = switchesRead;
  if (joined && fresh(joined.sentAt)) {
    return joined.answer.then((answer) =>
      answer.switchesUnread && fresh(joined.sentAt) ? readSwitches() : answer,
    );
  }
  const read = { sentAt: systemClock.now().getTime(), answer: readSwitches() };
  switchesRead = read;
  void read.answer.finally(() => {
    if (switchesRead === read) switchesRead = null;
  });
  return read.answer;
}

/** 켜진 기능 스위치. 읽지 못하면 만들기, 충전, 공유는 꺼진 것으로 보고 switchesUnread 로 알린다 */
async function readSwitches(): Promise<Switches> {
  const result = await apiRequest<{ switches: { key: string; enabled: boolean }[] }>(
    "/v1/feature-switches",
    { timeoutMs: ACCOUNT_READ_TIMEOUT_MS },
  );
  const on = (key: string) =>
    result.ok && result.data.switches.some((row) => row.key === key && row.enabled);
  if (result.ok) {
    lastReleaseScope = on("release_scope_2") ? "second" : "first";
    lastShownScreens = {
      twinMarketOn: on("twin_market"),
      lookbookVisibilityOn: on("lookbook_visibility"),
      profileFollowOn: on("profile_follow"),
    };
  }
  return {
    generateOn: on("generate_look"),
    chargeOn: on("charge_gold") && hasPurchaseGateway(),
    shareOn: on("create_share_link"),
    twinUploadOn: on("twin_reference_upload"),
    ...lastShownScreens,
    feedPostsOn: on("feed_posts") && on("profile_follow") && on("lookbook_visibility"),
    wishlistOn: on("wishlist"),
    releaseScope: lastReleaseScope ?? "first",
    switchesUnread: !result.ok,
  };
}

/** 서버의 출시 범위. 서버 주소가 없거나 스위치를 읽지 못하면 1차 출시다 */
export async function loadReleaseScope(): Promise<ReleaseScope> {
  if (!hasApiServer()) return "first";
  return (await loadSwitches()).releaseScope;
}

/** 이 앱 실행에서 마지막으로 읽은 출시 범위. 아직 읽지 않았으면 1차 출시다 */
export function lastReadReleaseScope(): ReleaseScope {
  return lastReleaseScope ?? "first";
}

/** 이 앱 실행에서 출시 범위를 서버에서 읽었는지. 서버 주소가 없는 빌드는 늘 1차 출시라 읽은 것으로 본다 */
export function releaseScopeKnown(): boolean {
  return !hasApiServer() || lastReleaseScope !== null;
}

/**
 * 이 빌드에 결제 창이 있는지. 지금은 웹 개발 빌드의 「시험 결제」 하나다.
 * 아이폰 결제 어댑터는 iOS 묶음에서 더한다. 그전까지 아이폰 빌드는 충전 버튼을 숨긴다.
 */
export function hasPurchaseGateway(): boolean {
  return canDevSignIn();
}

/** 「이대로 입히기」 로 룩을 만들어 룩북에 저장할 수 있는지. 무대 단추를 보이는 조건과 같다 */
export async function canGenerateLooks(): Promise<boolean> {
  return hasApiServer() && (await loadSwitches()).generateOn;
}

/** 「공유 링크 만들기」 를 누를 수 있는지. 서버가 없거나 스위치를 읽지 못하면 거짓이다 */
export async function canCreateShareLinks(): Promise<boolean> {
  return hasApiServer() && (await loadSwitches()).shareOn;
}

/** 꾸민 트윈 정면 사진을 올려도 되는지. 서버가 없거나 스위치를 읽지 못하면 거짓이다 */
export async function canUploadTwinReference(): Promise<boolean> {
  return hasApiServer() && (await loadSwitches()).twinUploadOn;
}

/** 「트윈 마켓」 을 보일지. 서버가 없으면 거짓이고, 스위치를 읽지 못하면 이 실행에서 마지막으로 읽은 값이다 */
export async function canOpenTwinMarket(): Promise<boolean> {
  return hasApiServer() && (await loadSwitches()).twinMarketOn;
}

/** 룩북 공개 범위와 대표 룩을 보일지. 서버가 없으면 거짓이고, 스위치를 읽지 못하면 이 실행에서 마지막으로 읽은 값이다 */
export async function canUseLookbookVisibility(): Promise<boolean> {
  return hasApiServer() && (await loadSwitches()).lookbookVisibilityOn;
}

/** 남의 프로필, 팔로우, 받는 화면 만든 사람 줄을 보일지. 2차 출시 범위이고 profile_follow 가 켜져 있어야 한다 */
export async function canUseProfileFollow(): Promise<boolean> {
  if (!hasApiServer()) return false;
  const switches = await loadSwitches();
  return switches.releaseScope === "second" && switches.profileFollowOn;
}

/**
 * 지난 실행까지 이 세션에서 열려 있던 화면. 앱을 켤 때 이 값으로 먼저 그려, 하단 탭이 셋에서 다섯으로 바뀌지 않게 한다.
 * 열린 것만 적는다. 적힌 것이 없으면 아직 모르는 상태에서 시작한다. 그림만 정하고 서버 값을 읽으면 그 값으로 바꾼다.
 */
interface OpenScreens {
  feed?: true;
  wishlist?: true;
  styles?: true;
  /** 이번 주 챌린지가 있어 홈 무대에 「챌린지」 버튼이 있었다 */
  challenge?: true;
  /** 로그인해 있었다. 마이의 「내 골드」 카드와 「내 공유 링크」 줄이 있었다 */
  signedIn?: true;
  /** 충전 버튼이 있었다 */
  charge?: true;
}

let savedScreens = readSavedScreens();

function readSavedScreens(): string | null {
  // 휴대폰을 켠 뒤 잠금을 풀기 전에는 보안 저장소를 읽지 못한다. 그때는 적힌 것이 없는 것으로 본다.
  try {
    return sessionStore.readOpenScreens();
  } catch {
    return null;
  }
}

function openScreensAtLaunch(): OpenScreens {
  try {
    return (JSON.parse(savedScreens ?? "{}") ?? {}) as OpenScreens;
  } catch {
    return {};
  }
}

const atLaunch = openScreensAtLaunch();

/** 지금 판정에서 열린 화면을 기기에 적는다. 바뀌었을 때만 적고, 모두 닫혔으면 지운다 */
function saveOpenScreens(): void {
  const open: OpenScreens = {
    ...(lastFeedOn ? { feed: true } : null),
    ...(lastWishlist?.on ? { wishlist: true } : null),
    ...(lastWishlist?.styles ? { styles: true } : null),
    ...(lastFeedOn && lastChallengeOn ? { challenge: true } : null),
    ...(lastMine?.signedIn ? { signedIn: true } : null),
    ...(lastMine?.chargeOn ? { charge: true } : null),
  };
  const text = Object.keys(open).length > 0 ? JSON.stringify(open) : null;
  if (text === savedScreens) return;
  savedScreens = text;
  void sessionStore.writeOpenScreens(text).catch(() => undefined);
}

/**
 * 마지막으로 판정한 홈 피드 열림. 앱을 켤 때는 지난 실행의 값에서 시작한다. 홈 첫 화면이 이 값으로 시트 탭을 그려 1차 출시 탭이 깜빡이지 않게 한다.
 * 아직 판정하지 않았으면 null 이다.
 */
let lastFeedOn: boolean | null = atLaunch.feed ?? null;
/** 마지막으로 읽었을 때 이번 주 챌린지가 있었는지. 앱을 켤 때는 지난 실행의 값에서 시작한다 */
let lastChallengeOn = atLaunch.challenge === true;

/** 홈 무대가 챌린지를 읽기 전에 「챌린지」 버튼 자리를 잡아 둘지. 늦게 끼어들면 아래 「룩북」 버튼이 밀린다 */
export function lastReadChallengeOn(): boolean {
  return lastChallengeOn;
}

/** 서버에서 읽은 이번 주 챌린지가 있는지를 적어 둔다 */
export function rememberChallengeOn(on: boolean): void {
  lastChallengeOn = on;
  saveOpenScreens();
}

/**
 * 마지막으로 읽은 로그인 상태와 충전 버튼. 앱을 켤 때는 지난 실행의 값에서 시작한다.
 * 마이가 서버를 기다리는 동안 이 값으로 자리를 잡아, 「내 골드」 카드가 늦게 끼어들어 아래 메뉴가 밀리지 않게 한다.
 */
let lastMine: Pick<AccountState, "signedIn" | "chargeOn"> | null =
  atLaunch.signedIn || atLaunch.charge
    ? { signedIn: atLaunch.signedIn === true, chargeOn: atLaunch.charge === true }
    : null;

export function lastReadMine(): Pick<AccountState, "signedIn" | "chargeOn"> | null {
  return lastMine;
}

/** 이 앱 실행에서 피드가 열린 것을 서버에서 읽었다 */
let feedReadOpen = false;

/**
 * 홈 「추천」, 「팔로잉」 피드와 게시물을 보일지. 로그인했고, 2차 출시 범위이고, 피드 스위치가 켜져 있어야 한다.
 * 로그인하지 않은 사용자의 홈은 2차 출시 범위에서도 1차 출시 탭이다.
 */
export async function canUseFeed(): Promise<boolean> {
  if (!hasApiServer() || !(await sessionToken())) {
    lastFeedOn = false;
    saveOpenScreens();
    return false;
  }
  const switches = await loadSwitches();
  // 스위치를 읽지 못했으면 앞서 판정한 값을 그대로 둔다(잠깐 끊긴 망에 탭이 바뀌지 않게).
  // 아직 판정한 적이 없으면 닫힌 것으로 답하되 판정하지 않은 채(null) 두어, 화면이 다시 읽게 한다.
  if (switches.switchesUnread) return lastFeedOn ?? false;
  lastFeedOn = switches.releaseScope === "second" && switches.feedPostsOn;
  feedReadOpen = lastFeedOn;
  saveOpenScreens();
  return lastFeedOn;
}

/**
 * 피드, 탐색, 게시물 읽기를 보내도 되는지. 이 앱 실행에서 열린 것을 서버에서 읽었으면 스위치를 다시 기다리지 않는다.
 * 하단 탭이 화면을 옮길 때마다 스위치를 다시 읽어 닫힌 값을 반영하고, 꺼진 기능의 요청은 서버가 거절한다.
 * 지난 실행의 기억만 있으면 스위치부터 읽는다.
 */
export async function mayReadFeed(): Promise<boolean> {
  if (feedReadOpen && lastFeedOn && (await sessionToken())) return true;
  return canUseFeed();
}

/**
 * 남의 프로필 읽기를 보내도 되는지. 피드가 열렸으면 프로필도 열려 있다. 까닭은 mayReadFeed 와 같다.
 * 스위치를 한 번도 읽지 못했으면 닫힌 것이 아니라 모르는 것이라 null 이다.
 */
export async function mayReadProfile(): Promise<boolean | null> {
  if (feedReadOpen && lastFeedOn && (await sessionToken())) return true;
  return (await canUseProfileFollow()) || (releaseScopeKnown() ? false : null);
}

/**
 * 마지막으로 판정한 홈 피드 열림. 지난 실행에서 열려 있었으면 참이고, 아직 판정하지 않았으면 null 이다.
 * 피드를 판정하기 전이라도 출시 범위를 1차로 읽었으면 피드가 열릴 수 없으므로 거짓이다.
 */
export function lastReadFeedOn(): boolean | null {
  if (lastFeedOn !== null) return lastFeedOn;
  return releaseScopeKnown() && lastReadReleaseScope() === "first" ? false : null;
}

/** 찜을 쓸 수 있는지와 그 가운데 트윈 마켓 상품 찜(「꾸미기」)을 쓸 수 있는지 */
export interface WishlistAccess {
  on: boolean;
  styles: boolean;
}

/** 마지막으로 판정한 찜 열림. 앱을 켤 때는 지난 실행의 값에서 시작한다. 하단 탭이 이 값으로 먼저 그려 「찜」 칸이 깜빡이지 않게 한다 */
let lastWishlist: WishlistAccess | null = atLaunch.wishlist
  ? { on: true, styles: atLaunch.styles === true }
  : null;
/** 이 앱 실행에서 찜이 열린 것을 서버에서 읽었다 */
let wishlistReadOpen = false;

/**
 * 찜 탭, 입은 옷 시트 「찜 N」, 하트를 보일지. 로그인했고, 2차 출시 범위이고, wishlist 스위치가 켜져 있어야 한다.
 * 「꾸미기」(트윈 마켓 상품 찜)는 twin_market 도 켜져 있어야 한다. 로그인하지 않으면 2차 출시 범위에서도 닫힌다.
 */
export async function loadWishlistAccess(): Promise<WishlistAccess> {
  if (!hasApiServer() || !(await sessionToken())) {
    lastWishlist = { on: false, styles: false };
    saveOpenScreens();
    return lastWishlist;
  }
  const switches = await loadSwitches();
  // 스위치를 읽지 못했으면 앞서 판정한 값을 그대로 둔다(잠깐 끊긴 망에 탭이 바뀌지 않게).
  if (switches.switchesUnread && lastWishlist !== null) return lastWishlist;
  const on = switches.releaseScope === "second" && switches.wishlistOn;
  lastWishlist = { on, styles: on && switches.twinMarketOn };
  wishlistReadOpen = on;
  saveOpenScreens();
  return lastWishlist;
}

/** 찜 목록 읽기를 보내도 되는지. 까닭은 mayReadFeed 와 같다 */
export async function mayReadWishlist(): Promise<boolean> {
  if (wishlistReadOpen && lastWishlist?.on && (await sessionToken())) return true;
  return canUseWishlist();
}

export async function canUseWishlist(): Promise<boolean> {
  return (await loadWishlistAccess()).on;
}

/** 마지막으로 판정한 찜 열림. 지난 실행에서 열려 있었으면 그 값이다. 아직 판정하지 않았으면 null, 출시 범위를 1차로 읽었으면 닫힘이다 */
export function lastReadWishlistAccess(): WishlistAccess | null {
  if (lastWishlist !== null) return lastWishlist;
  return releaseScopeKnown() && lastReadReleaseScope() === "first" ? { on: false, styles: false } : null;
}

/** 계정 공개 범위. 빈 값은 아직 정하지 않은 상태이고 남에게는 「나만 보기」 로 보인다 */
export type AccountVisibility = ProfileVisibility | null;

/**
 * 계정 공개 범위. 로그인 전이거나 읽지 못하면 undefined 다. 가입할 때 첫 값을 보내지 못해 아직 빈 값이면 여기서 보낸다.
 * 두면 성인 계정도 게시물이 「나만 보기」 로 올라가고 댓글을 달지 못한다.
 */
export async function loadAccountVisibility(): Promise<AccountVisibility | undefined> {
  const token = await sessionToken();
  if (!token) return undefined;
  const result = await apiRequest<{ visibility: AccountVisibility }>("/v1/me/visibility", { token });
  if (!result.ok) return undefined;
  if (result.data.visibility !== null) return result.data.visibility;
  const { db } = await getDeviceDb();
  const { birthDate } = await readProfile(db);
  return (await sendInitialAccountVisibility(birthDate, toKstDateString(systemClock.now()))) ?? null;
}

/** 설정 「공개 범위」 시트에서 고른 값을 저장한다 */
export async function saveAccountVisibility(visibility: ProfileVisibility): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest("/v1/me/visibility", {
    method: "PUT",
    token,
    body: { visibility },
  });
  return result.ok;
}

/**
 * 계정 공개 범위의 첫 값을 기기 생년월일로 정해 보낸다. 서버 값이 빈 값일 때만 저장되고, 지금 서버 값을 돌려준다.
 * 생년월일이 없거나 로그인 전이거나 스위치가 꺼져 있으면 보내지 않는다. 서버 빈 값은 「나만 보기」 로 보이므로 닫힌 채다.
 */
export async function sendInitialAccountVisibility(
  birthDate: string | null,
  today: string,
): Promise<AccountVisibility | undefined> {
  const token = await sessionToken();
  if (!token || birthDate === null || !(await canUseLookbookVisibility())) return undefined;
  const result = await apiRequest<{ visibility: AccountVisibility }>("/v1/me/visibility/initial", {
    method: "POST",
    token,
    body: { visibility: defaultProfileVisibility(birthDate, today) },
  });
  return result.ok ? result.data.visibility : undefined;
}

/** 무대 단추, 마이, 설정이 쓰는 계정 값. 서버가 없으면 모두 빈 값이다. */
export async function loadAccount(): Promise<AccountState> {
  const turn = accountTurn;
  const next = await readAccount();
  // 읽는 사이 로그인이나 로그아웃, 골드 변화가 있었으면 앞 계정의 답이다. 다시 읽은 값을 준다
  if (turn !== accountTurn) return loadAccount();
  lastAccount = next;
  // 스위치를 읽지 못했으면 충전 버튼은 앞서 읽은 값을 그대로 둔다
  lastMine = {
    signedIn: next.signedIn,
    chargeOn: next.switchesUnread ? lastMine?.chargeOn === true : next.chargeOn,
  };
  saveOpenScreens();
  return next;
}

async function readAccount(): Promise<AccountState> {
  if (!hasApiServer()) return SIGNED_OUT;
  const token = await sessionToken();
  const switchesLoad = loadSwitches();
  if (!token) return { ...SIGNED_OUT, server: true, ...(await switchesLoad) };
  const [me, gold, switches] = await Promise.all([
    apiRequest<{ consent: ConsentState }>("/v1/me", { token, timeoutMs: ACCOUNT_READ_TIMEOUT_MS }),
    apiRequest<GoldSummary>("/v1/gold", { token, timeoutMs: ACCOUNT_READ_TIMEOUT_MS }),
    switchesLoad,
  ]);
  if (!me.ok && me.status === 401) {
    await forgetSession();
    return { ...SIGNED_OUT, server: true, ...switches };
  }
  // 토큰이 살아 있으면 계정은 삭제 대기가 아니다. 응답을 잃은 신청이 남긴 임시 기록을 지운다.
  if (me.ok) await clearDeletionRecordIfAny();
  return {
    server: true,
    ...switches,
    signedIn: true,
    consent: me.ok ? me.data.consent : null,
    gold: gold.ok ? gold.data : null,
  };
}

/**
 * 가입 시트 「시험 계정으로 계속하기」 를 보일지. 웹 개발 빌드와, EXPO_PUBLIC_DEV_SIGN_IN=1 로 구운 기기 시험 빌드에서 보인다.
 * 출시 서버는 시험 로그인 주소를 열지 않아 이 값이 켜져도 로그인되지 않는다.
 */
export function canDevSignIn(): boolean {
  if (!hasApiServer()) return false;
  return (__DEV__ && Platform.OS === "web") || process.env.EXPO_PUBLIC_DEV_SIGN_IN === "1";
}

/**
 * 시험 계정으로 로그인한다. subject 는 브라우저마다 하나라 같은 브라우저는 같은 사용자다.
 * 삭제 대기 계정이면 서버가 삭제를 취소하고, 기기의 신청 기록만 지운다. 기한이 지난 계정은 409 다.
 */
export async function signInWithTestAccount(): Promise<SignInOutcome> {
  const subject = sessionStore.devSubject();
  if (!canDevSignIn() || !subject) return "failed";
  const result = await apiRequest<{ token: string; deletionCancelled?: boolean }>("/v1/dev/login", {
    method: "POST",
    body: { subject },
  });
  if (!result.ok) return result.error === "account_deleted" ? "accountDeleted" : "failed";
  await sessionStore.write(result.data.token);
  lastMine = { signedIn: true, chargeOn: lastMine?.chargeOn === true };
  // 로그인에 성공하면 그 계정은 삭제 대기가 아니다. 취소된 신청이나 응답을 잃은 신청의 기록을 지운다.
  await clearDeletionRecordIfAny();
  accountChanged();
  return result.data.deletionCancelled === true ? "deletionCancelled" : "signedIn";
}

export type SocialSignInOutcome = SignInOutcome | "unreachable";

/**
 * 「카카오로 시작하기」, 「Google로 시작하기」 의 서버 로그인. 받은 세션 토큰을 기기 세션 저장소에 둔다.
 * 지금은 기기마다 하나인 시험 subject 로 로그인해, 같은 기기는 늘 같은 서버 사용자다.
 */
export async function signInWithSocialAccount(
  provider: SocialProvider,
): Promise<SocialSignInOutcome> {
  const result = await socialSignIn(provider, sessionStore.socialSubject());
  if (result.kind === "unreachable") return "unreachable";
  if (result.kind === "accountDeleted") return "accountDeleted";
  if (result.kind === "failed") return "failed";
  await sessionStore.write(result.token);
  lastMine = { signedIn: true, chargeOn: lastMine?.chargeOn === true };
  await clearDeletionRecordIfAny();
  accountChanged();
  return result.deletionCancelled ? "deletionCancelled" : "signedIn";
}

async function clearDeletionRecordIfAny(): Promise<void> {
  const text = await sessionStore.readDeletionRecord().catch(() => null);
  if (text !== null) await sessionStore.clearDeletionRecord().catch(() => undefined);
}

/**
 * 기기 토큰, 생성 요청, 읽은 알림 표시, 홈 화면 룩과 그 오린 그림을 지운다. 옷장, 「내 코디」, 견본 룩은 그대로다.
 * 다음 로그인이 다른 계정일 수 있어, 서버에 닿지 못한 채 앞 계정의 룩 그림이 홈에 남지 않게 한다.
 */
async function clearDeviceSession(): Promise<void> {
  await sessionStore.clear();
  const { db } = await getDeviceDb();
  await deleteAllGenerationRequests(db);
  await deleteAllNotificationReads(db);
  await clearHomeLook(db);
  lookCutout.removeAll();
}

/**
 * 로그아웃: 서버 세션을 끊고, 기기 토큰, 생성 요청, 읽은 알림 표시를 지운 뒤 화면이 들고 있던 서버 값을 비우게 한다.
 * 옷장, 「내 코디」, 견본 룩은 기기에 그대로 둔다. 서버에 닿지 못해도 기기 쪽은 로그아웃한다.
 * 기기 토큰이나 기기 표 줄을 지우지 못하면 false 다. 계정 바꾸기도 로그아웃을 거친다.
 */
export async function signOut(): Promise<boolean> {
  const token = await sessionToken();
  if (token) await apiRequest("/v1/auth/sign-out", { method: "POST", token });
  try {
    await clearDeviceSession();
  } catch {
    return false;
  }
  accountChanged();
  return true;
}

/** 「계정 삭제」 화면의 「충전한 골드 N」 값(유상 잔액). 읽지 못하면 null */
export async function loadDeletionPreview(): Promise<number | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ paidBalance: number }>("/v1/account/deletion-preview", {
    token,
  });
  if (!result.ok && result.status === 401) await forgetSession();
  return result.ok ? result.data.paidBalance : null;
}

/**
 * 「계정 삭제 신청」. 보내기 직전에 신청 기록을 임시 기한(지금 + 7일)으로 적는다. 응답을 잃어도 7일 뒤 시트가 뜨게 하려고서다.
 * 성공하면 서버 기한으로 덮어쓰고 기기 쪽도 로그아웃한다(서버가 세션을 모두 철회했다).
 * 서버가 4xx 로 분명히 거절했을 때만 임시 기록을 지운다. 닿지 못했거나 5xx 면 신청이 들어갔을 수 있어 남긴다.
 * 401 은 앞 신청이 이미 세션을 철회했을 수 있어 기록을 남기고 기기 쪽을 로그아웃한다(`signedOut`).
 */
export async function requestAccountDeletion(): Promise<DeletionRequestOutcome> {
  const token = await sessionToken();
  if (!token) return "failed";
  const marker = await deviceInstallMarker();
  const existing = parseDeletionRecord(await sessionStore.readDeletionRecord().catch(() => null));
  // 앞에서 응답을 잃은 신청의 임시 기록이 있으면 그 시각을 둔다. 실제 서버 기한에 더 가깝다.
  if (existing === null || existing.installMarker !== marker) {
    const provisional = provisionalDeletionRecord(systemClock.now(), marker);
    await sessionStore.writeDeletionRecord(serializeDeletionRecord(provisional));
  }
  const result = await apiRequest<{ deletionDueAt: string }>("/v1/account/deletion-request", {
    method: "POST",
    token,
  });
  if (!result.ok) {
    if (result.status === 401) {
      await forgetSession();
      return "signedOut";
    }
    if (result.status >= 400 && result.status < 500) {
      await sessionStore.clearDeletionRecord().catch(() => undefined);
    }
    return "failed";
  }
  const confirmed = {
    requestedAt: systemClock.now().toISOString(),
    dueAt: result.data.deletionDueAt,
    installMarker: marker,
    confirmed: true,
  };
  await sessionStore.writeDeletionRecord(serializeDeletionRecord(confirmed)).catch(() => undefined);
  await clearDeviceSession().catch(() => sessionStore.clear().catch(() => undefined));
  accountChanged();
  return "requested";
}

/**
 * 앱을 열 때 「계정 삭제가 끝났어요」 를 띄울지. 이 설치가 적은 신청 기록의 기한이 지났을 때다.
 * 깨졌거나 다른 설치(앱을 지우고 다시 설치하기 전)가 적은 기록은 조용히 지운다.
 */
export async function deletionFinishedOnDevice(): Promise<boolean> {
  const text = await sessionStore.readDeletionRecord().catch(() => null);
  if (text === null) return false;
  const state = deletionRecordState(text, await deviceInstallMarker(), systemClock.now());
  if (state === "discard") await sessionStore.clearDeletionRecord().catch(() => undefined);
  return state === "finished";
}

/**
 * 「그대로 두기」: 세션 토큰, 생성 요청, 신청 기록을 지운다. 로그아웃과 같은 정리라 읽은 알림 표시도 지운다.
 * 옷장과 「내 코디」 는 그대로다.
 */
export async function keepDeviceRecords(): Promise<void> {
  await clearDeviceSession();
  await sessionStore.clearDeletionRecord();
  accountChanged();
}

/**
 * 「이 휴대폰에서도 삭제」: 옷 그림 파일, 홈 화면 룩 오린 그림, 기기 DB 의 모든 표, 세션 토큰, 웹의 시험 로그인 subject, 신청 기록을 지운다.
 * 파일을 먼저 지운다. DB 를 먼저 비우고 끊기면 파일 경로를 아는 곳이 없어 남은 파일을 지울 수 없다.
 * 신청 기록은 맨 끝에 지운다. 중간에 실패하면 다음에 앱을 열 때 시트가 다시 뜬다.
 */
export async function deleteDeviceRecords(): Promise<void> {
  await garmentMedia.removeAll();
  lookCutout.removeAll();
  await resetDeviceStorage();
  await sessionStore.clear();
  await sessionStore.clearDevSubject();
  await sessionStore.clearDeletionRecord();
  accountChanged();
}

export interface ConsentProvider {
  provider: string | null;
  country: string | null;
  /** AI 업체 서버가 받은 자료를 두는 날 수. 켜 둔 공급사 줄이 없으면 null */
  retentionDays: number | null;
}

/** AI 업체 서버의 자료 보관 기간(날 수). 서버가 켜 둔 공급사 줄 값이고, 못 읽으면 null */
export async function loadPhotoRetention(): Promise<number | null> {
  return (await loadConsentProvider())?.retentionDays ?? null;
}

/** 동의 화면의 받는 곳과 보관 기간. 서버가 켜 둔 공급사 줄에서 읽는다 */
export async function loadConsentProvider(): Promise<ConsentProvider | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<ConsentProvider>("/v1/consents/generation-transfer", { token });
  if (!result.ok) return null;
  return {
    provider: result.data.provider,
    country: result.data.country,
    retentionDays: result.data.retentionDays,
  };
}

export type ConsentResult = "agreed" | "outdated" | "unavailable" | "failed";

/** 「동의하고 만들기」: 앱 문구의 판으로 동의한다. 서버 판과 다르면 outdated, 켜 둔 공급사가 없으면 unavailable */
export async function agreeConsent(): Promise<ConsentResult> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest("/v1/consents", {
    method: "POST",
    token,
    body: { kind: CONSENT_KIND, textVersion: CONSENT_TEXT_VERSION },
  });
  if (result.ok) {
    accountChanged();
    return "agreed";
  }
  if (result.error === "consent_text_outdated") return "outdated";
  return result.error === "provider_unavailable" ? "unavailable" : "failed";
}

/** 설정 「동의 철회」 */
export async function withdrawConsent(): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest("/v1/consents/withdraw", {
    method: "POST",
    token,
    body: { kind: CONSENT_KIND },
  });
  if (result.ok) accountChanged();
  return result.ok;
}
