import { drawAsImage, ImageFormat, loadData, Skia, type SkImage } from "@shopify/react-native-skia";
import type { PresetTwinKey, TwinLandmarks, TwinParams } from "@nuno/twin";
import { STAGE_PINK } from "./stage-config";
import { TWIN_ASSETS } from "./twin-assets";
import { twinFigureLayers, twinMeshPoints } from "./twin-figure-canvas";
import { TWIN_FRONT_JPEG_QUALITY, twinFrontLayout } from "./twin-front-layout";

async function loadImage(source: unknown): Promise<SkImage> {
  // 웹 구현은 this 로 CanvasKit 을 읽어 메서드를 떼어 넘기면 안 된다.
  const image = await loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) throw new Error("트윈 사진을 읽지 못했어요");
  return image;
}

/**
 * 꾸민 트윈을 화면 밖에서 그려 JPEG 바이트로 낸다. 무대와 같은 그물, 마스크, 분홍 바탕을 쓴다.
 * 웹에서는 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(twin-front-render.web.tsx).
 */
export async function drawTwinFront(
  twinKey: PresetTwinKey,
  params: TwinParams,
): Promise<Uint8Array> {
  const assets = TWIN_ASSETS[twinKey];
  const landmarks = assets.landmarks as TwinLandmarks;
  const [photo, mask] = await Promise.all([loadImage(assets.base), loadImage(assets.mask)]);
  const layout = twinFrontLayout(landmarks.image);
  const mesh = twinMeshPoints(landmarks, params, layout.rect);
  const image = await drawAsImage(
    twinFigureLayers({ photo, mask, mesh, image: landmarks.image, background: STAGE_PINK }),
    { width: layout.width, height: layout.height },
  );
  if (image === null) throw new Error("트윈 사진을 그리지 못했어요");
  return image.encodeToBytes(ImageFormat.JPEG, TWIN_FRONT_JPEG_QUALITY);
}
