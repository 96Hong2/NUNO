import {
  BlendMode,
  FilterMode,
  MipmapMode,
  Skia,
  TileMode,
  vec,
  VertexMode,
  type SkCanvas,
  type SkImage,
} from "@shopify/react-native-skia";
import type { TwinPoint } from "@nuno/twin";
import type { GarmentMesh } from "./garment-mesh";

/** 옷 그물을 Skia 캔버스에 그린다. place 는 그물 점(사진 대비 0~1)을 캔버스 픽셀로 옮긴다 */
export function drawGarmentMesh(
  canvas: SkCanvas,
  image: SkImage,
  mesh: GarmentMesh,
  place: (point: TwinPoint) => TwinPoint,
): void {
  const vertices = Skia.MakeVertices(
    VertexMode.Triangles,
    mesh.positions.map((point) => {
      const { x, y } = place(point);
      return vec(x, y);
    }),
    mesh.textures.map((point) => vec(point.x * image.width(), point.y * image.height())),
    undefined,
    mesh.indices,
  );
  const shader = image.makeShaderOptions(
    TileMode.Decal,
    TileMode.Decal,
    FilterMode.Linear,
    MipmapMode.Linear,
  );
  const paint = Skia.Paint();
  try {
    paint.setShader(shader);
    canvas.drawVertices(vertices, BlendMode.SrcOver, paint);
  } finally {
    paint.dispose();
    shader.dispose();
    vertices.dispose();
  }
}
