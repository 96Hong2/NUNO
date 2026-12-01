import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { drawTwinFront } from "./twin-front-drawing";

/** 꾸민 트윈 정면 사진(JPEG 바이트). 아이폰은 Skia 가 설치 파일에 들어 있어 바로 그린다. 웹은 .web.tsx 다. */
export function renderTwinFront(twinKey: PresetTwinKey, params: TwinParams): Promise<Uint8Array> {
  return drawTwinFront(twinKey, params);
}
