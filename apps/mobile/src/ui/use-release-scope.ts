import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { lastReadReleaseScope, loadReleaseScope, type ReleaseScope } from "../composition/account";

/**
 * 서버 출시 범위. 2차 출시 화면 요소는 이 값이 「second」 일 때만 그린다.
 * 마지막으로 읽은 값으로 그리고, 화면이 보일 때마다 서버에서 다시 읽는다.
 */
export function useReleaseScope(): ReleaseScope {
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
  return scope;
}
