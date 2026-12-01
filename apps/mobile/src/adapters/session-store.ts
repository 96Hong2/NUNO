import { deleteItemAsync, getItemAsync, setItemAsync } from "expo-secure-store";

// 서버 세션 토큰과 계정 삭제 신청 기록을 기기 보안 저장소(iOS 키체인, 안드로이드 키스토어)에 둔다.
// 웹은 session-store.web.ts 다.

const TOKEN_KEY = "nuno.session-token";
/** 마지막으로 결제 창을 연 시각(ISO). 앱을 켤 때 구매 대조를 부를지 정한다. 로그아웃해도 남긴다 */
const PURCHASE_ATTEMPT_KEY = "nuno.purchase-attempt-at";
const DELETION_KEY = "nuno.deletion-request";

export interface SessionStore {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
  /** 시험 로그인 subject. 웹 개발 빌드와 기기 시험 빌드에서만 있고 나머지는 null 이다 */
  devSubject(): string | null;
  readPurchaseAttemptAt(): Promise<string | null>;
  writePurchaseAttemptAt(at: string): Promise<void>;
  /** 시험 로그인 subject 를 지운다. 다음 시험 로그인은 새 사용자다. 기기에서는 할 일이 없다 */
  clearDevSubject(): Promise<void>;
  /** 계정 삭제 신청 기록(글 하나). 없으면 null */
  readDeletionRecord(): Promise<string | null>;
  writeDeletionRecord(text: string): Promise<void>;
  clearDeletionRecord(): Promise<void>;
}

export const sessionStore: SessionStore = {
  read: () => getItemAsync(TOKEN_KEY),
  write: (token) => setItemAsync(TOKEN_KEY, token),
  clear: () => deleteItemAsync(TOKEN_KEY),
  // 기기 시험 빌드는 사용자 하나로 충분해 고정 subject 를 쓴다
  devSubject: () => (process.env.EXPO_PUBLIC_DEV_SIGN_IN === "1" ? "ios-dev" : null),
  readPurchaseAttemptAt: () => getItemAsync(PURCHASE_ATTEMPT_KEY),
  writePurchaseAttemptAt: (at) => setItemAsync(PURCHASE_ATTEMPT_KEY, at),
  clearDevSubject: () => Promise.resolve(),
  readDeletionRecord: () => getItemAsync(DELETION_KEY),
  writeDeletionRecord: (text) => setItemAsync(DELETION_KEY, text),
  clearDeletionRecord: () => deleteItemAsync(DELETION_KEY),
};
