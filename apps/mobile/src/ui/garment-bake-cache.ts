import { useEffect, useState } from "react";

/** 기억해 두는 구운 그림 수. 넘으면 가장 오래 쓰지 않은 것부터 버린다 */
const MAX_BAKED = 40;
/** 굽기가 이만큼(ms) 끝나지 않으면 null 로 두고 늘리지 않은 그림을 보인다. 옷이 계속 비어 있지 않게 한다 */
const BAKE_TIMEOUT_MS = 5000;

const cache = new Map<string, Promise<string | null>>();
let queue: Promise<string | null> = Promise.resolve(null);

/** 같은 옷과 같은 맞춤 값은 한 번만 굽는다. 굽지 못하면 null 이고 기억하지 않아 다음에 다시 굽는다 */
export function cachedBake(
  key: string,
  bake: () => Promise<string | null>,
): Promise<string | null> {
  const found = cache.get(key);
  if (found) {
    cache.delete(key);
    cache.set(key, found);
    return found;
  }
  const baking = Promise.race([
    // 앞 굽기가 끝난 뒤 굽는다. 작은 무대가 여럿인 화면에서 화면이 한꺼번에 멈추지 않는다.
    (queue = queue.then(bake, bake).catch(() => null)),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), BAKE_TIMEOUT_MS)),
  ]).then((uri) => {
    if (uri === null) cache.delete(key);
    return uri;
  });
  cache.set(key, baking);
  const oldest = cache.keys().next().value;
  if (cache.size > MAX_BAKED && oldest !== undefined) cache.delete(oldest);
  return baking;
}

/** 구운 그림의 주소. 굽는 중은 undefined, 굽지 못하면 null 이다 */
export function useBaked(
  key: string,
  bake: () => Promise<string | null>,
): string | null | undefined {
  const [baked, setBaked] = useState<{ key: string; uri: string | null }>();
  useEffect(() => {
    let live = true;
    void cachedBake(key, bake).then((uri) => {
      if (live) setBaked({ key, uri });
    });
    return () => {
      live = false;
    };
    // bake 는 렌더마다 새 함수지만 key 가 같으면 같은 그림을 굽는다.
  }, [key]);
  return baked?.key === key ? baked.uri : undefined;
}
