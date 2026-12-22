import { ImageFormat, loadData, Skia } from "@shopify/react-native-skia";
import type { GarmentMesh } from "./garment-mesh";
import { drawGarmentMesh } from "./garment-mesh-draw";

/** 옷 그림보다 이만큼 크게 굽는다. 늘린 가장자리가 확대한 무대에서도 매끈하다 */
const BAKE_SCALE = 2;
/** 구운 그림의 긴 변 상한(픽셀) */
const BAKE_LONG_SIDE = 1600;

/**
 * 그물로 늘린 옷을 그물을 감싼 상자 크기의 투명 PNG 로 구워 data 주소로 낸다. 옷 그림을 읽지 못하면 null 이다.
 * box 는 늘리기 전 옷 상자(사진 대비 0~1)다. 웹은 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(garment-bake.web.ts).
 */
export async function drawBakedGarment(
  source: number | string,
  mesh: GarmentMesh,
  box: { width: number; height: number },
): Promise<string | null> {
  const image = await loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) return null;
  try {
    const { bounds } = mesh;
    const full = {
      width: (image.width() * bounds.width) / box.width,
      height: (image.height() * bounds.height) / box.height,
    };
    const scale = Math.min(BAKE_SCALE, BAKE_LONG_SIDE / Math.max(full.width, full.height));
    const width = Math.max(1, Math.round(full.width * scale));
    const height = Math.max(1, Math.round(full.height * scale));
    const surface = Skia.Surface.Make(width, height);
    if (surface === null) return null;
    try {
      drawGarmentMesh(surface.getCanvas(), image, mesh, (point) => ({
        x: ((point.x - bounds.x) / bounds.width) * width,
        y: ((point.y - bounds.y) / bounds.height) * height,
      }));
      surface.flush();
      const snapshot = surface.makeImageSnapshot();
      // 아이폰 Skia 는 인코딩에 실패하면 타입과 달리 null 을 낸다.
      const base64 = snapshot.encodeToBase64(ImageFormat.PNG) as string | null;
      snapshot.dispose();
      return base64 ? `data:image/png;base64,${base64}` : null;
    } finally {
      surface.dispose();
    }
  } finally {
    image.dispose();
  }
}
