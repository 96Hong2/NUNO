/**
 * 결과 사진과 올린 입력 사진을 두는 곳(비공개 버킷 하나). 지금은 로컬 디스크다.
 * 버킷과 키가 오면 R2 어댑터가 같은 꼴을 구현한다.
 */
export interface ResultStore {
  /** 파일이 없으면 null. */
  read(key: string): Promise<Uint8Array | null>;
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  copy(fromKey: string, toKey: string): Promise<void>;
  /** 없는 키를 지워도 오류가 아니다. */
  remove(key: string): Promise<void>;
  /** 접두어(`u/<사용자 ID>/` 꼴, 끝은 `/`) 아래 파일을 모두 지운다. 없는 접두어를 지워도 오류가 아니다. */
  removePrefix(prefix: string): Promise<void>;
  /** 앱이 결과를 여는 주소. 기한은 `RESULT_URL_TTL_SECONDS` 이고, `notAfter` 가 더 이르면 그 시각이다. */
  signedUrl(key: string, now: Date, notAfter?: Date): Promise<{ url: string; expiresAt: string }>;
}

/** 이미지 검사. worker 의 출력 검사와 API 의 트윈 사진 올리기가 쓴다. 검사 회사가 정해지면 진짜 어댑터를 더한다. */
export interface ImageCheck {
  check(image: Uint8Array): Promise<"pass" | "fail">;
}

export interface PushMessage {
  userId: string;
  jobId: string;
  status: "succeeded" | "failed";
}

/** 작업이 끝나면 그 사용자 기기로 알린다. 지금 어댑터는 로그만 남긴다. */
export interface PushSender {
  send(message: PushMessage): Promise<void>;
}
