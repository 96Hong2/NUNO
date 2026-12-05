import { POST_SAVED, POST_UNSAVED, SAVE_FAILED, toggleSave, type SaveState } from "@nuno/feed";
import { useEffect, useRef, useState } from "react";
import { useAppToast } from "./app-toast";

/**
 * 북마크 하나의 화면 값. 누른 직후 바꾸고 서버에 보낸다. 서버가 받은 뒤에 「저장했어요」, 「취소했어요」 를 띄우고,
 * 실패하면 앞 값으로 되돌리고 실패 알림만 띄운다(성공 알림 뒤에 되돌리면 두 알림이 부딪친다).
 * source 는 initial 을 꺼낸 서버 응답 객체다. 다시 읽어 이 객체가 바뀌면 initial 로 다시 맞춘다(useLike 와 같다).
 */
export function useSave(
  initial: SaveState,
  source: unknown,
  send: (saved: boolean) => Promise<boolean>,
  toastOffset?: { bottom: number },
): { state: SaveState; toggle: () => void } {
  const toast = useAppToast();
  const [state, setState] = useState(initial);
  const current = useRef(initial);
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current) return;
    current.current = initial;
    setState(initial);
  }, [source]);

  const toggle = async () => {
    if (busy.current) return;
    const before = current.current;
    const next = toggleSave(before);
    busy.current = true;
    current.current = next;
    setState(next);
    const ok = await send(next.saved);
    busy.current = false;
    if (!ok) {
      current.current = before;
      setState(before);
      toast.show(SAVE_FAILED, undefined, toastOffset);
      return;
    }
    toast.show(next.saved ? POST_SAVED : POST_UNSAVED, undefined, toastOffset);
  };
  return { state, toggle: () => void toggle() };
}
