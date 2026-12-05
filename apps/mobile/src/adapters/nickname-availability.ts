import type { NicknameAvailability, ServerNickname } from "@nuno/profile";
import { apiRequest } from "./api-client";

/** 서버가 없는 빌드에서 다른 사람이 쓰는 것으로 정해 둔 닉네임 */
const TAKEN_NICKNAMES = new Set(["taken"]);

/** 서버가 없는 빌드의 가짜 닉네임 중복 확인. 서버를 부르지 않는다. */
export const fakeNicknameAvailability: NicknameAvailability = {
  isAvailable: (nickname) => Promise.resolve(!TAKEN_NICKNAMES.has(nickname.toLowerCase())),
};

/** 서버 닉네임 주소. 로그인한 사용자의 세션 토큰으로 부르고, 서버에 닿지 못하거나 거절되면 던진다. */
export function serverNickname(token: string): NicknameAvailability & ServerNickname {
  return {
    async isAvailable(nickname) {
      const result = await apiRequest<{ available: boolean }>(
        `/v1/nicknames/availability?name=${encodeURIComponent(nickname)}`,
        { token },
      );
      if (!result.ok) throw new Error(`닉네임 중복 확인 실패: ${result.error}`);
      return result.data.available;
    },
    async save(nickname) {
      const result = await apiRequest("/v1/me/nickname", {
        method: "PUT",
        token,
        body: { nickname },
      });
      if (result.ok) return "saved";
      if (result.error === "nickname_taken") return "taken";
      // 「프로필 편집」 은 이 글을 그대로 알림으로 띄운다.
      throw new Error("닉네임을 저장하지 못했어요. 잠시 후 다시 시도해 주세요");
    },
    async read() {
      const result = await apiRequest<{ user: { nickname: string | null } }>("/v1/me", { token });
      if (!result.ok) throw new Error(`닉네임 읽기 실패: ${result.error}`);
      return result.data.user.nickname;
    },
  };
}
