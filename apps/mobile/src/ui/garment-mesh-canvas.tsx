import {
  Canvas,
  FilterMode,
  ImageShader,
  loadData,
  MipmapMode,
  Skia,
  vec,
  Vertices,
  type SkImage,
} from "@shopify/react-native-skia";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImageSourcePropType } from "react-native";
import { afterLastDraw } from "./after-last-draw";
import type { GarmentMesh } from "./garment-mesh";
import { skiaDataSource } from "./skia-data-source";

export interface GarmentMeshCanvasProps {
  source: ImageSourcePropType;
  mesh: GarmentMesh;
  /** 캔버스 크기(화면 점). 그물을 감싼 상자가 이 크기로 펼쳐진다 */
  width: number;
  height: number;
  /** 옷 그림을 읽어 처음 그린 뒤 한 번 부른다 */
  onReady: () => void;
  /** 옷 그림을 Skia 가 읽지 못하면 부른다 */
  onFail: () => void;
}

// 큰 옷 그림을 작게 줄여 그리는 일이 많아 밉맵으로 표본을 뽑아 계단이 지지 않게 한다.
const SAMPLING = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };

/**
 * 다리를 맞춘 옷 그림을 트윈 그물과 같이 휜 그물로 그린다. 그물을 감싼 상자가 캔버스를 꽉 채운다.
 * 웹에서는 canvaskit.wasm 을 받은 뒤에만 이 파일을 읽는다(garment-mesh-host.web.tsx).
 */
export default function GarmentMeshCanvas({
  source,
  mesh,
  width,
  height,
  onReady,
  onFail,
}: GarmentMeshCanvasProps) {
  const [image, setImage] = useState<SkImage | null>(null);
  const shown = useRef<SkImage | null>(null);
  // 화면이 돌아올 때마다 같은 주소의 소스 객체가 새로 와도 그림을 다시 읽지 않게 주소 값으로 견준다.
  const data = skiaDataSource(source);
  useEffect(() => {
    let live = true;
    void loadData(data as number, (bytes) => Skia.Image.MakeImageFromEncoded(bytes))
      .then((made) => {
        if (!live) {
          made?.dispose();
          return;
        }
        if (!made) {
          onFail();
          return;
        }
        // 앞 그림은 새 그림으로 다시 그린 뒤에 지운다. 새 그림을 읽는 동안에는 앞 그림을 그대로 그린다.
        const old = shown.current;
        shown.current = made;
        setImage(made);
        if (old) afterLastDraw(() => old.dispose());
      })
      .catch(onFail);
    return () => {
      live = false;
    };
  }, [data, onFail]);
  useEffect(
    () => () => {
      const last = shown.current;
      shown.current = null;
      if (last) afterLastDraw(() => last.dispose());
    },
    [],
  );

  const points = useMemo(() => {
    if (!image) return null;
    const { bounds } = mesh;
    const sx = bounds.width > 0 ? width / bounds.width : 0;
    const sy = bounds.height > 0 ? height / bounds.height : 0;
    return {
      vertices: mesh.positions.map((p) => vec((p.x - bounds.x) * sx, (p.y - bounds.y) * sy)),
      textures: mesh.textures.map((t) => vec(t.x * image.width(), t.y * image.height())),
    };
  }, [image, mesh, width, height]);

  const loaded = image !== null;
  useEffect(() => {
    if (!loaded) return;
    // 캔버스는 다음 화면 갱신 때 그린다. 두 번 기다려 그린 뒤에 알린다.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(onReady);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [loaded, onReady]);

  return (
    <Canvas style={{ width, height }}>
      {image && points ? (
        <Vertices
          vertices={points.vertices}
          textures={points.textures}
          indices={mesh.indices}
          mode="triangles"
        >
          <ImageShader
            image={image}
            fit="fill"
            rect={{ x: 0, y: 0, width: image.width(), height: image.height() }}
            sampling={SAMPLING}
          />
        </Vertices>
      ) : null}
    </Canvas>
  );
}
