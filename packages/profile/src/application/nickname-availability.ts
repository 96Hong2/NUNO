import { normalizeDisplayName } from "../domain";

/** 닉네임을 다른 사람이 쓰는지 묻는 포트. 지금은 앱의 가짜 어댑터가, 나중에는 서버 주소가 답한다. */
export interface NicknameAvailability {
  isAvailable(nickname: string): Promise<boolean>;
}

export type NicknameCheck =
  | { kind: "invalid" }
  | { kind: "taken"; nickname: string }
  | { kind: "available"; nickname: string };

/** 「중복 확인」. 이름 규칙(1~20자)에 맞지 않으면 포트를 부르지 않는다. */
export async function checkNickname(
  port: NicknameAvailability,
  value: string,
): Promise<NicknameCheck> {
  const nickname = normalizeDisplayName(value);
  if (nickname === null) return { kind: "invalid" };
  return (await port.isAvailable(nickname))
    ? { kind: "available", nickname }
    : { kind: "taken", nickname };
}
