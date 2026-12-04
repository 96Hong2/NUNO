import type { PresetTwinKey, TwinHair } from "@nuno/twin";
import { useEffect, useState } from "react";
import { loadTwinHairs, onTwinLookChange } from "../composition/twin";

type Hairs = Partial<Record<PresetTwinKey, TwinHair>>;

// 얼굴 원 여럿이 같은 값을 쓰므로 한 번 읽어 나눠 쓴다. 꾸민 값을 저장하면 다시 읽는다.
let hairs: Hairs = {};
const listeners = new Set<(next: Hairs) => void>();

function reload(): Promise<void> {
  return loadTwinHairs().then(
    (next) => {
      hairs = next;
      for (const listener of listeners) listener(next);
    },
    () => undefined,
  );
}

onTwinLookChange(() => void reload());

/** 프리셋 여섯의 저장한 헤어. 얼굴 원과 트윈 사진이 그 트윈의 저장한 머리로 보이게 쓴다 */
export function useTwinHairs(): Hairs {
  const [value, setValue] = useState(hairs);
  useEffect(() => {
    listeners.add(setValue);
    // 계정을 바꾸거나 기기 기록을 지운 뒤에도 맞게 붙을 때마다 다시 읽는다.
    void reload();
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}
