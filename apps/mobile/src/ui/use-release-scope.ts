import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  lastReadReleaseScope,
  loadReleaseScope,
  releaseScopeKnown,
  type ReleaseScope,
} from "../composition/account";

interface ReleaseScopeState {
  scope: ReleaseScope;
  /**
   * 이 앱 실행에서 아직 출시 범위를 읽지 못했으면 서버에서 읽을 때까지 기다려 그 값을 돌려준다.
   * 읽은 적이 있으면 바로 지금 값을 돌려준다. 저장처럼 되돌리기 어려운 동작 앞에서 부른다.
   */
  confirm: () => Promise<ReleaseScope>;
}

/**
 * 서버 출시 범위. 2차 출시 화면 요소는 이 값이 「second」 일 때만 그린다.
 * 마지막으로 읽은 값으로 그리고, 화면이 보일 때마다 서버에서 다시 읽는다.
 */
export function useReleaseScope(): ReleaseScopeState {
  const [scope, setScope] = useState<ReleaseScope>(lastReadReleaseScope);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      loadReleaseScope().then(
        (next) => {
          if (live) setScope(next);
        },
        () => undefined,
      );
      return () => {
        live = false;
      };
    }, []),
  );
  const confirm = useCallback(async () => {
    const next = releaseScopeKnown()
      ? lastReadReleaseScope()
      : await loadReleaseScope().catch(() => lastReadReleaseScope());
    setScope(next);
    return next;
  }, []);
  return { scope, confirm };
}
