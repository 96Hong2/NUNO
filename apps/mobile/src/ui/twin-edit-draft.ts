import type { PresetTwinKey, TwinParams } from "@nuno/twin";

// 「트윈 꾸미기」 가 아직 저장하지 않은 값. 꾸미기 화면이 떠 있는 동안만 두고, 그 위에 연 체형 편집이
// 꾸미던 모습(헤어, 메이크업, 얼굴형, 눈)으로 시작하게 읽는다. 기기 DB 에는 적지 않는다.
let held: { twinKey: PresetTwinKey; params: TwinParams } | null = null;

/** 꾸미기 화면이 지금 값을 적어 둔다 */
export function holdTwinEditDraft(twinKey: PresetTwinKey, params: TwinParams): void {
  held = { twinKey, params };
}

/** 꾸미기 화면이 닫힐 때 지운다. 다른 트윈 값이면 그대로 둔다 */
export function releaseTwinEditDraft(twinKey: PresetTwinKey): void {
  if (held?.twinKey === twinKey) held = null;
}

/** 그 트윈을 꾸미는 중인 값. 꾸미기 화면이 떠 있지 않으면 null */
export function twinEditDraftFor(twinKey: PresetTwinKey): TwinParams | null {
  return held?.twinKey === twinKey ? held.params : null;
}
