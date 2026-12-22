import { deleteItemAsync, getItem, getItemAsync, setItem, setItemAsync } from "expo-secure-store";

// 서버 세션 토큰과 계정 삭제 신청 기록을 기기 보안 저장소(iOS 키체인, 안드로이드 키스토어)에 둔다.
// 웹은 session-store.web.ts 다.

const TOKEN_KEY = "nuno.session-token";
/** 마지막으로 결제 창을 연 시각(ISO). 앱을 켤 때 구매 대조를 부를지 정한다. 로그아웃해도 남긴다 */
const PURCHASE_ATTEMPT_KEY = "nuno.purchase-attempt-at";
const DELETION_KEY = "nuno.deletion-request";
/** 이 세션에서 열려 있던 2차 출시 화면. 토큰을 지울 때 함께 지운다 */
const OPEN_SCREENS_KEY = "nuno.open-screens";
/** 기기 시험 빌드의 시험 로그인 subject. 없으면 처음부터 쓰던 고정 값 「ios-dev」 다 */
const DEV_SUBJECT_KEY = "nuno.dev-subject";
const LEGACY_DEV_SUBJECT = "ios-dev";
/** 간편 가입 시험 토큰의 subject. 기기마다 한 번 만들고 「앱 초기화」 와 로그아웃이 지우지 않는다 */
const SOCIAL_SUBJECT_KEY = "nuno.social-dev-subject";

export interface SessionStore {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  /** 토큰과 열려 있던 화면 기록을 함께 지운다 */
  clear(): Promise<void>;
  /** 열려 있던 화면 기록(글 하나). 첫 화면을 그리기 전에 읽어야 해 기다리지 않고 돌려준다. 없으면 null */
  readOpenScreens(): string | null;
  /** null 이면 기록을 지운다 */
  writeOpenScreens(text: string | null): Promise<void>;
  /** 시험 로그인 subject. 웹 개발 빌드와 기기 시험 빌드에서만 있고 나머지는 null 이다 */
  devSubject(): string | null;
  readPurchaseAttemptAt(): Promise<string | null>;
  writePurchaseAttemptAt(at: string): Promise<void>;
  /** 시험 로그인 subject 를 지운다. 다음 시험 로그인은 새 사용자다 */
  clearDevSubject(): Promise<void>;
  /**
   * 간편 가입 시험 토큰(`dev-kakao:<subject>`)의 subject. 처음 부를 때 만들어 둔다.
   * 같은 기기는 같은 카카오 계정처럼 늘 같은 서버 사용자로 들어간다.
   */
  socialSubject(): string;
  /** 계정 삭제 신청 기록(글 하나). 없으면 null */
  readDeletionRecord(): Promise<string | null>;
  writeDeletionRecord(text: string): Promise<void>;
  clearDeletionRecord(): Promise<void>;
}

export const sessionStore: SessionStore = {
  read: () => getItemAsync(TOKEN_KEY),
  write: (token) => setItemAsync(TOKEN_KEY, token),
  clear: async () => {
    await deleteItemAsync(TOKEN_KEY);
    await deleteItemAsync(OPEN_SCREENS_KEY);
  },
  readOpenScreens: () => getItem(OPEN_SCREENS_KEY),
  writeOpenScreens: (text) =>
    text === null ? deleteItemAsync(OPEN_SCREENS_KEY) : setItemAsync(OPEN_SCREENS_KEY, text),
  // 기기 시험 빌드는 저장해 둔 subject 를 쓰고, 처음에는 예전부터 쓰던 고정 값으로 이전 시험 계정을 잇는다.
  devSubject: () => {
    if (process.env.EXPO_PUBLIC_DEV_SIGN_IN !== "1") return null;
    return getItem(DEV_SUBJECT_KEY) ?? LEGACY_DEV_SUBJECT;
  },
  readPurchaseAttemptAt: () => getItemAsync(PURCHASE_ATTEMPT_KEY),
  writePurchaseAttemptAt: (at) => setItemAsync(PURCHASE_ATTEMPT_KEY, at),
  // 「앱 초기화」, 「이 휴대폰에서도 삭제」 뒤 다음 시험 로그인이 새 서버 계정이 되게 새 subject 를 적는다.
  clearDevSubject: () => {
    const next = `ios-dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return setItemAsync(DEV_SUBJECT_KEY, next);
  },
  socialSubject: () => {
    const saved = getItem(SOCIAL_SUBJECT_KEY);
    if (saved) return saved;
    const subject = `ios-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    setItem(SOCIAL_SUBJECT_KEY, subject);
    return subject;
  },
  readDeletionRecord: () => getItemAsync(DELETION_KEY),
  writeDeletionRecord: (text) => setItemAsync(DELETION_KEY, text),
  clearDeletionRecord: () => deleteItemAsync(DELETION_KEY),
};
