import { WithSkiaWeb } from "@shopify/react-native-skia/lib/module/web";
import type { TwinFigureCanvasProps } from "./twin-figure-canvas";

// canvaskit.wasm 은 웹 서버 뿌리(/canvaskit.wasm)에서 받는다. 기본값은 지금 주소 기준 상대 경로라
// /twin/edit 같은 하위 경로에서는 /twin/canvaskit.wasm 을 찾는다.
const SKIA_WEB_OPTIONS = { locateFile: (file: string) => `/${file}` };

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
