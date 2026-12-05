import { DOUBLE_TAP_MS, LIKE_FAILED, likeOnDoubleTap, toggleLike, type LikeState } from "@nuno/feed";
import { useEffect, useRef, useState } from "react";
import { useAppToast } from "./app-toast";

/**
 * 좋아요 하나의 화면 값. 누른 직후 바꾸고 send 가 실패하면 앞 값으로 되돌리고 알린다.
 * 서버에서 새 값을 받으면(initial 이 바뀌면) 그 값으로 다시 맞춘다.
 */
export function useLike(
  initial: LikeState,
  send: (liked: boolean) => Promise<boolean>,
  toastOffset?: { bottom: number },
): { state: LikeState; toggle: () => void; likeByDoubleTap: () => void } {
  const toast = useAppToast();
  const [state, setState] = useState(initial);
  const current = useRef(initial);
  const busy = useRef(false);
  useEffect(() => {
    current.current = initial;
    setState(initial);
  }, [initial.liked, initial.likeCount]);

  const apply = async (next: LikeState) => {
    const before = current.current;
    if (busy.current || next.liked === before.liked) return;
    busy.current = true;
    current.current = next;
    setState(next);
    const ok = await send(next.liked);
    busy.current = false;
    if (!ok) {
      current.current = before;
      setState(before);
      toast.show(LIKE_FAILED, undefined, toastOffset);
    }
  };
  return {
    state,
    toggle: () => void apply(toggleLike(current.current)),
    likeByDoubleTap: () => void apply(likeOnDoubleTap(current.current)),
  };
}

/**
 * 한 번 누르기와 두 번 누르기를 가른다. 한 번 누르기는 DOUBLE_TAP_MS 를 기다린 뒤 부른다.
 * 돌려준 함수를 onPress 에 꽂는다.
 */
export function useDoubleTap(onSingle: () => void, onDouble: () => void): () => void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const single = useRef(onSingle);
  single.current = onSingle;
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      onDouble();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      single.current();
    }, DOUBLE_TAP_MS);
  };
}
