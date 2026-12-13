import { WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import type { GarmentMeshCanvasProps } from "./garment-mesh-canvas";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";

/** 웹은 canvaskit.wasm 을 받은 뒤 캔버스 파일을 읽는다. 받는 동안은 아무것도 그리지 않는다. */
export function GarmentMeshHost(props: GarmentMeshCanvasProps) {
  return (
    <WithSkiaWeb
      getComponent={() => import("./garment-mesh-canvas")}
      opts={SKIA_WEB_OPTIONS}
      componentProps={props}
    />
  );
}
