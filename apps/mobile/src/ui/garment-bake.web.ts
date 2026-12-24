import { LoadSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import type { drawBakedGarment } from "./garment-bake-reader";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";

/** 그물로 늘린 옷을 그림 한 장으로 굽는다. 웹은 canvaskit.wasm 을 받은 뒤 아이폰과 같은 Skia 파일을 쓴다 */
export const bakeGarment: typeof drawBakedGarment = async (source, mesh, box) => {
  await LoadSkiaWeb(SKIA_WEB_OPTIONS);
  const reader = await import("./garment-bake-reader");
  return reader.drawBakedGarment(source, mesh, box);
};
