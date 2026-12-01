import TwinFigureCanvas, { type TwinFigureCanvasProps } from "./twin-figure-canvas";

/** 아이폰은 Skia 가 설치 파일에 들어 있어 캔버스를 바로 그린다. 웹은 twin-figure-host.web.tsx 다. */
export function TwinFigureHost(props: TwinFigureCanvasProps) {
  return <TwinFigureCanvas {...props} />;
}
