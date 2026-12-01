import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import type { PresetTwinKey, TwinParams } from "@nuno/twin";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";

/**
 * 꾸민 트윈 정면 사진(JPEG 바이트). 무대가 화면에 없을 수도 있어 canvaskit.wasm 을 직접 받은 뒤
 * 그리기 파일을 읽는다.
 */
export async function renderTwinFront(
  twinKey: PresetTwinKey,
  params: TwinParams,
): Promise<Uint8Array> {
  await LoadSkiaWeb(SKIA_WEB_OPTIONS);
  const { drawTwinFront } = await import("./twin-front-drawing");
  return drawTwinFront(twinKey, params);
}
