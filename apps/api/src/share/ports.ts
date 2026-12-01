/** 「AI 생성」 을 얹은 공유 사본 그림. 원본이 JPEG 가 아니면 사본을 만들지 않는다. */
export type AiLabelResult =
  | { ok: true; bytes: Uint8Array; contentType: "image/jpeg" }
  | { ok: false; error: "unsupported_image" };

/**
 * 저장한 완성 룩 원본의 왼쪽 위에 「AI 생성」 표시를 얹는다.
 * 그림 라이브러리는 어댑터에만 두고, 공유 코드는 이 포트만 부른다.
 */
export interface AiLabeler {
  label(original: Uint8Array): Promise<AiLabelResult>;
}
