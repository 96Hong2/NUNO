// 서버는 사진 주소를 읽을 때마다 새로 서명한다. 같은 사진도 주소가 달라져, 화면을 다시 열 때마다 처음부터 다시 받는다.
// 얼마 전에 받은 주소가 있으면 그것을 그대로 써서 이미 받은 사진을 다시 받지 않게 한다.

/**
 * 받은 주소를 다시 쓰는 시간. 서버 서명 기한은 10분이다. 남은 5분은 그 주소로 사진을 아직 열지 않은 화면의 몫이다.
 * 서버와 휴대폰의 시계가 다를 수 있어 주소에 적힌 기한이 아니라 받은 뒤 흐른 시간으로 본다.
 */
const REUSE_MS = 5 * 60 * 1000;
/** 이만큼 쌓이면 시간이 지난 주소를 버린다 */
const SWEEP_SIZE = 300;

/** 서명한 주소의 질의 값. 로컬 저장소는 sig, R2 는 X-Amz-Signature 다 */
const SIGNED = /^https?:\/\/[^?]+\?.*\b(sig|X-Amz-Signature)=/;

const received = new Map<string, { url: string; at: number }>();

const photoOf = (url: string): string => url.slice(0, url.indexOf("?"));

/** 서버 응답에서 읽은 글자가 서명한 사진 주소이고 같은 사진의 주소를 얼마 전에 받았으면 그 주소를, 아니면 그대로 돌려준다 */
export function reusePhotoUrl(text: string): string {
  if (!SIGNED.test(text)) return text;
  const photo = photoOf(text);
  const now = Date.now();
  const last = received.get(photo);
  if (last && now >= last.at && now - last.at < REUSE_MS) return last.url;
  if (received.size >= SWEEP_SIZE) {
    for (const [key, entry] of received) if (now - entry.at >= REUSE_MS) received.delete(key);
  }
  received.set(photo, { url: text, at: now });
  return text;
}

/** 이 주소로 사진을 열지 못했다. 다음에 읽을 때 새 주소를 쓴다 */
export function forgetPhotoUrl(url: string): void {
  if (!SIGNED.test(url)) return;
  const photo = photoOf(url);
  if (received.get(photo)?.url === url) received.delete(photo);
}
