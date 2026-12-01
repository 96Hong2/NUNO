import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync } from "expo-crypto";

/** 글자(UTF-8)의 SHA-256 을 소문자 16진수로 낸다. 꾸민 값 해시를 만든다. */
export function sha256Hex(text: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, text, { encoding: CryptoEncoding.HEX });
}
