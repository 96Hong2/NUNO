import { useEffect, useRef, useState } from "react";

/**
 * 누른 값을 바로 보이고 서버에 보내는 화면 값 하나(하트, 북마크).
 * 보내는 중에 또 누르면 버리지 않는다. 화면을 먼저 바꾸고, 앞 요청이 끝난 뒤 마지막 값만 이어서 보낸다.
 * 서버가 마지막 값을 받으면 onSent, 실패하면 서버가 받아 둔 값으로 되돌리고, 받지 못한 값으로 onFailed 를 부른다.
 * source 는 initial 을 꺼낸 서버 응답 객체다. 목록을 다시 읽어 이 객체가 바뀔 때마다 initial 로 다시 맞춘다.
 * 값이 앞과 같아도 맞춘다: 이 화면에서 누른 결과는 initial 에 들어가지 않아서다. 요청이 도는 중에는 맞추지 않는다.
 */
export function useLatestSend<S>(
  initial: S,
  source: unknown,
  {
    isOn,
    send,
    onSent,
    onFailed,
  }: {
    isOn: (state: S) => boolean;
    send: (on: boolean) => Promise<boolean>;
    onSent?: (state: S) => void;
    onFailed: (target: S) => void;
  },
): { state: S; change: (next: (now: S) => S) => void } {
  const [state, setState] = useState(initial);
  const current = useRef(initial);
  const confirmed = useRef(initial);
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current) return;
    current.current = initial;
    confirmed.current = initial;
    setState(initial);
  }, [source]);

  const flush = async () => {
    if (busy.current) return;
    busy.current = true;
    let ok = true;
    let target = current.current;
    while (ok && isOn(current.current) !== isOn(confirmed.current)) {
      target = current.current;
      ok = await send(isOn(target));
      if (ok) confirmed.current = target;
    }
    busy.current = false;
    if (ok) {
      onSent?.(current.current);
      return;
    }
    current.current = confirmed.current;
    setState(confirmed.current);
    onFailed(target);
  };

  const change = (next: (now: S) => S) => {
    const value = next(current.current);
    if (isOn(value) === isOn(current.current)) return;
    current.current = value;
    setState(value);
    void flush();
  };
  return { state, change };
}
