import {
  drawAsPicture,
  ImageFormat,
  loadData,
  Skia,
  type SkImage,
} from "@shopify/react-native-skia";
import type { PresetTwinKey, TwinLandmarks, TwinParams } from "@nuno/twin";
import { STAGE_PINK } from "./stage-config";
import { twinAssetsFor, twinMakeupLayer } from "./twin-assets";
import { makeupTexture, twinFigureLayers, twinMeshPoints } from "./twin-figure-canvas";
import { TWIN_FRONT_JPEG_QUALITY, twinFrontLayout } from "./twin-front-layout";

async function loadImage(source: unknown): Promise<SkImage> {
  // 웹 구현은 this 로 CanvasKit 을 읽어 메서드를 떼어 넘기면 안 된다.
  const image = await loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) throw new Error("트윈 사진을 읽지 못했어요");
  return image;
}

interface Disposable {
  dispose(): void;
}

/**
 * 꾸민 트윈을 화면 밖에서 그려 JPEG 바이트로 낸다. 무대와 같은 헤어 칸, 그물, 마스크, 메이크업, 분홍 바탕을 쓴다.
 * 웹에서는 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(twin-front-render.web.tsx).
 *
 * 웹 Skia 객체는 GC 로 풀리지 않아 다 쓴 뒤 dispose 한다. drawAsImage 는 그릴 때마다 WebGL
 * 문맥을 새로 만들고 풀지 않아, CPU 표면(Surface.Make)에 직접 그린다.
 */
export async function drawTwinFront(
  twinKey: PresetTwinKey,
  params: TwinParams,
): Promise<Uint8Array> {
  const assets = twinAssetsFor(twinKey, params.hair);
  const layer = twinMakeupLayer(twinKey, params.makeup, params.hair);
  const landmarks = assets.landmarks as TwinLandmarks;
  const held: Disposable[] = [];
  const hold = <T extends Disposable>(object: T): T => {
    held.push(object);
    return object;
  };
  try {
    const sources = layer ? [assets.base, assets.mask, layer.image] : [assets.base, assets.mask];
    const loaded = await Promise.allSettled(sources.map(loadImage));
    for (const item of loaded) if (item.status === "fulfilled") hold(item.value);
    const [photo, mask, makeupImage] = loaded.map((item) => {
      if (item.status === "rejected") throw item.reason;
      return item.value;
    }) as [SkImage, SkImage, SkImage | undefined];
    const makeup =
      layer && makeupImage ? makeupTexture(makeupImage, layer, photo, landmarks.image) : null;
    if (makeup) hold(makeup.image);
    const layout = twinFrontLayout(landmarks.image);
    const mesh = twinMeshPoints(landmarks, params, layout.rect);
    const picture = hold(
      await drawAsPicture(
        twinFigureLayers({
          photo,
          mask,
          mesh,
          image: landmarks.image,
          background: STAGE_PINK,
          makeup,
        }),
      ),
    );
    const surface = Skia.Surface.Make(layout.width, layout.height);
    if (surface === null) throw new Error("트윈 사진을 그리지 못했어요");
    hold(surface);
    surface.getCanvas().drawPicture(picture);
    surface.flush();
    const image = hold(surface.makeImageSnapshot());
    return image.encodeToBytes(ImageFormat.JPEG, TWIN_FRONT_JPEG_QUALITY);
  } finally {
    for (const object of held.reverse()) object.dispose();
  }
}
