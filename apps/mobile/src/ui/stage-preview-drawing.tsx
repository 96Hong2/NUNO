import { layered, NO_ADJUST, refKey, type Outfit } from "@nuno/outfit";
import {
  isDefaultTwinParams,
  pointsOnMesh,
  warpBox,
  type PresetTwinKey,
  type TwinLandmarks,
  type TwinParams,
  type TwinPoint,
} from "@nuno/twin";
import { legBands } from "@nuno/wardrobe";
import {
  BlendMode,
  FilterMode,
  ImageFormat,
  loadData,
  MipmapMode,
  Skia,
  TileMode,
  vec,
  VertexMode,
  type SkImage,
} from "@shopify/react-native-skia";
import { lookPhotoOf, type CatalogItem } from "./coordi-catalog";
import { skiaDataSource } from "./skia-data-source";
import { garmentMesh } from "./garment-mesh";
import { drawnOnStage, STAGE_PINK } from "./stage-config";
import { readGarmentAlpha } from "./garment-alpha";
import { garmentFrame, garmentLegs, legFitCandidate, type Landmarks } from "./stage-layout";
import { twinAssetsFor } from "./twin-assets";
import { twinMeshOf } from "./twin-figure-frame";
import { drawTwinFront } from "./twin-front-drawing";
import { TWIN_FRONT_JPEG_QUALITY, TWIN_FRONT_WIDTH, twinFrontLayout } from "./twin-front-layout";

interface Disposable {
  dispose(): void;
}

async function loadImage(source: number | string): Promise<SkImage> {
  // 웹 구현은 this 로 CanvasKit 을 읽어 메서드를 떼어 넘기면 안 된다.
  const image = await loadData(source as number, (data) => Skia.Image.MakeImageFromEncoded(data));
  if (image === null) throw new Error("무대 그림을 읽지 못했어요");
  return image;
}

/** 상자 안에 그림을 비율 그대로 넣는 자리(resizeMode contain) */
function contain(
  box: { x: number; y: number; width: number; height: number },
  image: { width: number; height: number },
) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return Skia.XYWHRect(
    box.x + (box.width - width) / 2,
    box.y + (box.height - height) / 2,
    width,
    height,
  );
}

/**
 * 「코디」 무대에서 입힌 모습을 화면 밖에서 그려 JPEG 바이트로 낸다. 개발 서버 가짜 공급사가 결과로 돌려주고,
 * 「무대 그림 함께」 공급사 줄은 옷의 크기와 자리를 알리는 그림으로 보낸다.
 * 서버가 공급사에 보내는 트윈 사진과 같은 틀에 그린다. 꾸민 트윈은 꾸민 정면 사진, 처음 값이면 기본 사진이다. 옷은 무대와 같은 자리 계산(garmentFrame)과
 * 「옷 조정」 값(옮기기, 크기, 각도, 좌우 반전)으로 아래부터 겹친다. 추천 코디와 같은 조합이면 착장 사진을 그린다.
 * cutouts 면 추천 코디도 옷 그림을 겹쳐 그린다.
 */
export async function drawStagePreview(
  twinKey: PresetTwinKey,
  params: TwinParams,
  outfit: Outfit,
  catalog: ReadonlyMap<string, CatalogItem>,
  { cutouts = false }: { cutouts?: boolean } = {},
): Promise<Uint8Array> {
  const held: Disposable[] = [];
  const hold = <T extends Disposable>(object: T): T => {
    held.push(object);
    return object;
  };
  try {
    const custom = !isDefaultTwinParams(params);
    const lookPhoto = custom || cutouts ? undefined : lookPhotoOf(twinKey, outfit);
    if (lookPhoto) {
      const photo = hold(await loadImage(skiaDataSource(lookPhoto)));
      const height = Math.round((photo.height() / photo.width()) * TWIN_FRONT_WIDTH);
      const surface = Skia.Surface.Make(TWIN_FRONT_WIDTH, height);
      if (surface === null) throw new Error("무대 그림을 그리지 못했어요");
      hold(surface);
      const canvas = surface.getCanvas();
      const paint = hold(Skia.Paint());
      canvas.drawImageRect(
        photo,
        Skia.XYWHRect(0, 0, photo.width(), photo.height()),
        Skia.XYWHRect(0, 0, TWIN_FRONT_WIDTH, height),
        paint,
      );
      surface.flush();
      return hold(surface.makeImageSnapshot()).encodeToBytes(
        ImageFormat.JPEG,
        TWIN_FRONT_JPEG_QUALITY,
      );
    }

    const assets = twinAssetsFor(twinKey, params.hair);
    const twinLandmarks = assets.landmarks as TwinLandmarks;
    const landmarks: Landmarks = { image: twinLandmarks.image, pose: twinLandmarks.pose };
    // 꾸민 트윈은 무대처럼 사진 몸 점으로 잡은 옷 자리에 체형 변형을 걸고, 옷 그림을 그 상자에 늘려 맞춘다.
    const warp = custom
      ? (box: { x: number; y: number; width: number; height: number }) =>
          warpBox(twinLandmarks, params, box)
      : undefined;
    // 다리를 맞춘 옷은 무대처럼 트윈 그물로 휘어 그린다.
    const warpPoints = (points: readonly TwinPoint[]) =>
      pointsOnMesh(twinMeshOf(twinLandmarks, params), points);
    const layout = custom ? twinFrontLayout(landmarks.image) : twinFrontLayout(landmarks.image, 0);
    const { rect } = layout;
    const surface = Skia.Surface.Make(layout.width, layout.height);
    if (surface === null) throw new Error("무대 그림을 그리지 못했어요");
    hold(surface);
    const canvas = surface.getCanvas();
    canvas.drawColor(Skia.Color(STAGE_PINK));
    const paint = hold(Skia.Paint());
    if (custom) {
      // 꾸민 트윈은 정면 사진 캔버스 전체가 같은 자리다.
      const front = await drawTwinFront(twinKey, params);
      const twin = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(front));
      if (twin === null) throw new Error("트윈 사진을 읽지 못했어요");
      hold(twin);
      canvas.drawImageRect(
        twin,
        Skia.XYWHRect(0, 0, twin.width(), twin.height()),
        Skia.XYWHRect(0, 0, layout.width, layout.height),
        paint,
      );
    } else {
      // 처음 값이면 무대처럼 기본 사진을 사진 자리에 비율 그대로 넣는다.
      const photo = hold(await loadImage(skiaDataSource(assets.base)));
      canvas.drawImageRect(
        photo,
        Skia.XYWHRect(0, 0, photo.width(), photo.height()),
        contain(
          { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
          { width: photo.width(), height: photo.height() },
        ),
        paint,
      );
    }

    const pieces = layered(outfit).filter((piece) => drawnOnStage(piece, catalog));
    for (const piece of pieces) {
      const item = catalog.get(refKey(piece.ref));
      if (!item) continue;
      const image = hold(await loadImage(skiaDataSource(item.image)));
      const aspect = item.aspect ?? image.width() / image.height();
      const plain = garmentFrame(piece.category, piece.slot, landmarks, item, aspect, piece.wear);
      // 무대와 같은 알파 격자로 두 다리를 맞춘다.
      const alpha = legFitCandidate(piece.category, piece.slot)
        ? await readGarmentAlpha(item.image)
        : null;
      const legs = garmentLegs(piece.category, piece.slot, landmarks, item, aspect, alpha);
      const mesh = custom && legs ? garmentMesh(plain, legs, warpPoints) : null;
      const base = mesh ? mesh.bounds : warp ? warp(plain) : plain;
      // 체형 변형이 자리를 바꿨을 때만 옷 그림을 상자에 늘려 맞춘다.
      const stretched =
        base.x !== plain.x ||
        base.y !== plain.y ||
        base.width !== plain.width ||
        base.height !== plain.height;
      const adjust = piece.adjust ?? NO_ADJUST;
      const width = base.width * adjust.scale * rect.width;
      const height = base.height * adjust.scale * rect.height;
      const cx = rect.left + (base.x + base.width / 2 + adjust.offsetX) * rect.width;
      const cy = rect.top + (base.y + base.height / 2 + adjust.offsetY) * rect.height;
      canvas.save();
      canvas.translate(cx, cy);
      canvas.rotate(adjust.rotation, 0, 0);
      if (adjust.flipped) canvas.scale(-1, 1);
      const target = { x: -width / 2, y: -height / 2, width, height };
      const drawn = stretched
        ? Skia.XYWHRect(target.x, target.y, target.width, target.height)
        : contain(target, { width: image.width(), height: image.height() });
      if (mesh) {
        // 그물 꼭짓점을 감싼 상자 가운데 기준으로 「옷 조정」 크기를 건다. 각도와 좌우 반전은 위에서 걸었다.
        const centerX = base.x + base.width / 2;
        const centerY = base.y + base.height / 2;
        const vertices = hold(
          Skia.MakeVertices(
            VertexMode.Triangles,
            mesh.positions.map((point) =>
              vec(
                (point.x - centerX) * adjust.scale * rect.width,
                (point.y - centerY) * adjust.scale * rect.height,
              ),
            ),
            mesh.textures.map((point) => vec(point.x * image.width(), point.y * image.height())),
            undefined,
            mesh.indices,
          ),
        );
        const meshPaint = hold(Skia.Paint());
        meshPaint.setShader(
          hold(
            image.makeShaderOptions(
              TileMode.Decal,
              TileMode.Decal,
              FilterMode.Linear,
              MipmapMode.Linear,
            ),
          ),
        );
        canvas.drawVertices(vertices, BlendMode.SrcOver, meshPaint);
      } else if (legs) {
        // 무대와 같은 띠로 나눠 두 절반을 옮겨 그린다. 가랑이에서 무릎까지 띠는 기울여 옮기는 거리를 고르게 늘린다.
        const cut = image.width() * legs.split;
        for (const band of legBands(legs)) {
          const srcY = image.height() * band.top;
          const srcH = image.height() * (band.bottom - band.top);
          const dstH = (band.bottom - band.top) * drawn.height;
          for (const [shift, sx, sw, dx, dw] of [
            [band.left, 0, cut, 0, legs.split],
            [band.right, cut, image.width() - cut, legs.split, 1 - legs.split],
          ] as const) {
            canvas.save();
            canvas.translate(
              drawn.x + (dx + shift.from) * drawn.width,
              drawn.y + band.top * drawn.height,
            );
            const lean = (shift.to - shift.from) * drawn.width;
            if (lean !== 0) canvas.skew(lean / dstH, 0);
            canvas.drawImageRect(
              image,
              Skia.XYWHRect(sx, srcY, sw, srcH),
              Skia.XYWHRect(0, 0, dw * drawn.width, dstH),
              paint,
            );
            canvas.restore();
          }
        }
      } else {
        canvas.drawImageRect(
          image,
          Skia.XYWHRect(0, 0, image.width(), image.height()),
          drawn,
          paint,
        );
      }
      canvas.restore();
    }
    surface.flush();
    return hold(surface.makeImageSnapshot()).encodeToBytes(
      ImageFormat.JPEG,
      TWIN_FRONT_JPEG_QUALITY,
    );
  } finally {
    for (const object of held.reverse()) object.dispose();
  }
}
