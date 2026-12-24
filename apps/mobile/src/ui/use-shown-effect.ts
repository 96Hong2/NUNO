import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** 읽은 지 이만큼 지난 화면은 앱이 앞으로 올 때 다시 읽는다. 사진 주소를 다시 쓰는 시간과 같다 */
const STALE_MS = 5 * 60 * 1000;

/**
 * 화면이 보일 때 effect 를 부른다. useFocusEffect 와 같고, 다른 앱에 다녀왔을 때도 읽은 지 오래됐으면 한 번 더 부른다.
 * 서버 목록을 보이는 화면에 쓴다. effect 는 여러 번 불려도 되고, 읽지 못했을 때 보던 내용을 그대로 두어야 한다.
 */
export function useShownEffect(effect: () => void | (() => void)): void {
  const ranAt = useRef(0);
  const [returns, setReturns] = useState(0);
  useFocusEffect(
    useCallback(() => {
      ranAt.current = Date.now();
      return effect();
      // returns 가 바뀌면 보고 있는 화면만 다시 돈다.
    }, [effect, returns]),
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() - ranAt.current >= STALE_MS)
        setReturns((now) => now + 1);
    });
    return () => subscription.remove();
  }, []);
}
