import GarmentMeshCanvas, { type GarmentMeshCanvasProps } from "./garment-mesh-canvas";

/** 아이폰은 Skia 가 설치 파일에 들어 있어 캔버스를 바로 그린다. 웹은 garment-mesh-host.web.tsx 다. */
export function GarmentMeshHost(props: GarmentMeshCanvasProps) {
  return <GarmentMeshCanvas {...props} />;
}
