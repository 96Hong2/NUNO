import type { AlphaGrid } from "@nuno/wardrobe";
import { AlphaType, ColorType, loadData, Skia } from "@shopify/react-native-skia";

/** 옷 그림 알파를 이 긴 변 크기로 줄여 읽는다. 무대와 생성 요청 그림이 같은 격자를 쓴다 */
const ALPHA_LONG_SIDE = 128;

/**
 * 옷 그림(require 번호나 주소)을 Skia 로 풀어 긴 변 128 칸 알파 격자로 낸다.
 * 웹은 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(garment-alpha.web.ts).
 */
export async function decodeGarmentAlpha(source: number | string): Promise<AlphaGrid | null> {
  // 웹 구현은 this 로 CanvasKit 을 읽어 메서드를 떼어 넘기면 안 된다.
  const image = await loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) return null;
  try {
    const scale = ALPHA_LONG_SIDE / Math.max(image.width(), image.height());
    const width = Math.max(1, Math.round(image.width() * scale));
    const height = Math.max(1, Math.round(image.height() * scale));
    const surface = Skia.Surface.Make(width, height);
    if (surface === null) return null;
    try {
      const paint = Skia.Paint();
      surface
        .getCanvas()
        .drawImageRect(
          image,
          Skia.XYWHRect(0, 0, image.width(), image.height()),
          Skia.XYWHRect(0, 0, width, height),
          paint,
        );
      surface.flush();
      const snapshot = surface.makeImageSnapshot();
      const pixels = snapshot.readPixels(0, 0, {
        width,
        height,
        colorType: ColorType.RGBA_8888,
        alphaType: AlphaType.Unpremul,
      });
      paint.dispose();
      snapshot.dispose();
      if (!(pixels instanceof Uint8Array)) return null;
      const alpha = new Uint8Array(width * height);
      for (let i = 0; i < alpha.length; i += 1) alpha[i] = pixels[i * 4 + 3] ?? 0;
      return { width, height, alpha };
    } finally {
      surface.dispose();
    }
  } finally {
    image.dispose();
  }
}
