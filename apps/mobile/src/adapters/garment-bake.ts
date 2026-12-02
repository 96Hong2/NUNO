import {
  AlphaType,
  BlendMode,
  ColorType,
  FilterMode,
  ImageFormat,
  MipmapMode,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkCanvas,
  type SkImage,
  type SkSurface,
} from "@shopify/react-native-skia";
import type { BrushStroke, GarmentEdits, PreparedPhoto } from "@nuno/wardrobe";

/** 웹 어댑터와 같은 값. 원본과 누끼의 긴 변, 색 견본의 긴 변 */
const MAX_SIDE = 1024;
const PIXEL_SIDE = 64;
/** 이 알파보다 진한 점을 옷으로 보고 가장자리 자르기에 남긴다(웹과 같다) */
const TRIM_ALPHA = 8;

/** 픽셀은 늘 이 꼴로 읽는다. 기본값은 기기 표면 꼴(아이폰은 BGRA, premultiplied)이라 색 견본이 어긋난다 */
const RGBA = { colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul } as const;

interface Disposable {
  dispose(): void;
}

export interface BakedGarment {
  png: Uint8Array;
  width: number;
  height: number;
  /** 긴 변 64 로 줄인 RGBA(premultiply 하지 않은 값). 색 미리 고르기에 쓴다 */
  pixels: Uint8ClampedArray;
}

/** 긴 변이 limit 을 넘지 않게 줄인 크기 */
function fit(width: number, height: number, limit: number) {
  const ratio = Math.min(1, limit / Math.max(width, height));
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

const side = (value: number) => Math.max(1, Math.round(value));

function readRgba(image: SkImage): Uint8Array {
  const pixels = image.readPixels(0, 0, { ...RGBA, width: image.width(), height: image.height() });
  if (!(pixels instanceof Uint8Array))
    throw new Error("이미지를 처리하지 못했어요. 다시 시도해 주세요");
  return pixels;
}

/** 보이는 점이 든 가장 작은 네모. 다 투명하면 전체 */
function opaqueBounds(image: SkImage) {
  const width = image.width();
  const height = image.height();
  const data = readRgba(image);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) > TRIM_ALPHA) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, width, height };
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * 손본 값을 Skia CPU 표면(화면 밖)에 굽는다. 순서는 웹 어댑터 renderEdits 와 같다:
 * 누끼, 붓 자국, 가리기 한 번 더, 자르기, 돌리기, 투명한 가장자리 자르기(trim), 긴 변 64 색 견본.
 * 만든 표면, 그림, 경로, 물감은 끝에 모두 dispose 한다.
 */
export async function bakeGarment(
  photo: PreparedPhoto,
  edits: GarmentEdits,
  options: { trim: boolean },
): Promise<BakedGarment> {
  const held: Disposable[] = [];
  const hold = <T extends Disposable>(object: T): T => {
    held.push(object);
    return object;
  };
  const load = async (uri: string) => {
    const data = hold(await Skia.Data.fromURI(uri));
    const image = Skia.Image.MakeImageFromEncoded(data);
    if (image === null) throw new Error("이미지를 처리하지 못했어요. 다시 시도해 주세요");
    return hold(image);
  };
  const surface = (width: number, height: number): SkSurface => {
    const made = Skia.Surface.Make(side(width), side(height));
    if (made === null) throw new Error("이미지를 처리하지 못했어요. 다시 시도해 주세요");
    return hold(made);
  };
  const snapshot = (target: SkSurface) => {
    target.flush();
    return hold(target.makeImageSnapshot());
  };
  const paint = (blend: BlendMode) => {
    const made = hold(Skia.Paint());
    made.setAntiAlias(true);
    made.setBlendMode(blend);
    return made;
  };
  const drawScaled = (
    canvas: SkCanvas,
    image: SkImage,
    x: number,
    y: number,
    w: number,
    h: number,
    blend = BlendMode.SrcOver,
  ) =>
    canvas.drawImageRectOptions(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(x, y, w, h),
      FilterMode.Linear,
      MipmapMode.Linear,
      paint(blend),
    );

  try {
    const [original, cutout] = await Promise.all([load(photo.originalUri), load(photo.cutoutUri)]);
    const base = fit(original.width(), original.height(), MAX_SIDE);

    const work = surface(base.width, base.height);
    const workCanvas = work.getCanvas();
    drawScaled(workCanvas, cutout, 0, 0, base.width, base.height);
    applyStrokes(workCanvas, original, edits.strokes, base, {
      hold,
      paint,
      drawScaled,
    });
    const worked = snapshot(work);

    const crop = edits.crop;
    const cropped = surface(crop.width * base.width, crop.height * base.height);
    cropped.getCanvas().drawImage(worked, -crop.x * base.width, -crop.y * base.height);
    const croppedImage = snapshot(cropped);

    const cw = croppedImage.width();
    const ch = croppedImage.height();
    const turned = edits.rotation % 180 === 0;
    const rotated = surface(turned ? cw : ch, turned ? ch : cw);
    const rotatedCanvas = rotated.getCanvas();
    rotatedCanvas.translate(rotated.width() / 2, rotated.height() / 2);
    rotatedCanvas.rotate(edits.rotation, 0, 0);
    rotatedCanvas.drawImage(croppedImage, -cw / 2, -ch / 2);
    let result = snapshot(rotated);

    if (options.trim) {
      const bounds = opaqueBounds(result);
      const trimmed = surface(bounds.width, bounds.height);
      trimmed.getCanvas().drawImage(result, -bounds.x, -bounds.y);
      result = snapshot(trimmed);
    }

    const small = fit(result.width(), result.height(), PIXEL_SIDE);
    const sample = surface(small.width, small.height);
    drawScaled(sample.getCanvas(), result, 0, 0, side(small.width), side(small.height));
    const pixels = new Uint8ClampedArray(readRgba(snapshot(sample)));

    return {
      png: result.encodeToBytes(ImageFormat.PNG),
      width: result.width(),
      height: result.height(),
      pixels,
    };
  } finally {
    for (const object of held.reverse()) object.dispose();
  }
}

interface StrokeTools {
  hold: <T extends Disposable>(object: T) => T;
  paint: (blend: BlendMode) => ReturnType<typeof Skia.Paint>;
  drawScaled: (
    canvas: SkCanvas,
    image: SkImage,
    x: number,
    y: number,
    w: number,
    h: number,
    blend?: BlendMode,
  ) => void;
}

/**
 * 붓 자국을 원본 크기 그림에 칠한다. 지우기와 가리기는 투명하게, 복원은 그 자리에 원본을 되돌린다.
 * 가리기 자국은 끝에 한 번 더 지운다. 뒤에 칠한 복원이 가린 얼굴을 되돌리지 못하게 한다.
 */
function applyStrokes(
  canvas: SkCanvas,
  original: SkImage,
  strokes: readonly BrushStroke[],
  size: { width: number; height: number },
  tools: StrokeTools,
): void {
  const covers = strokes.filter((stroke) => stroke.mode === "cover");
  for (const stroke of [...strokes, ...covers]) {
    const builder = Skia.PathBuilder.Make();
    stroke.points.forEach((point, index) => {
      const x = point.x * size.width;
      const y = point.y * size.height;
      if (index === 0) {
        // 점 하나만 찍은 획도 둥근 끝으로 보이게 아주 짧은 선을 긋는다(웹과 같다).
        builder.moveTo(x, y);
        builder.lineTo(x + 0.01, y);
      } else builder.lineTo(x, y);
    });
    const path = tools.hold(builder.detach());
    const restore = stroke.mode === "restore";
    const brush = tools.paint(restore ? BlendMode.SrcOver : BlendMode.DstOut);
    brush.setStyle(PaintStyle.Stroke);
    brush.setStrokeCap(StrokeCap.Round);
    brush.setStrokeJoin(StrokeJoin.Round);
    brush.setStrokeWidth(stroke.radius * 2 * size.width);
    brush.setColor(Skia.Color("#000"));
    if (restore) {
      // 획 모양을 새 층에 칠하고, 그 안에만 원본을 남겨(SrcIn) 아래 그림 위에 얹는다.
      canvas.saveLayer();
      canvas.drawPath(path, brush);
      tools.drawScaled(canvas, original, 0, 0, size.width, size.height, BlendMode.SrcIn);
      canvas.restore();
    } else {
      canvas.drawPath(path, brush);
    }
  }
}
