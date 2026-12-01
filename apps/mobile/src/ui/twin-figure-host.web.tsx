import { WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import { SKIA_WEB_OPTIONS } from "./skia-web-options";
import type { TwinFigureCanvasProps } from "./twin-figure-canvas";

/** 웹은 canvaskit.wasm 을 받은 뒤 캔버스 파일을 읽는다. 받는 동안은 아무것도 그리지 않는다. */
export function TwinFigureHost(props: TwinFigureCanvasProps) {
  return (
    <WithSkiaWeb
      getComponent={() => import("./twin-figure-canvas")}
      opts={SKIA_WEB_OPTIONS}
      componentProps={props}
    />
  );
}
