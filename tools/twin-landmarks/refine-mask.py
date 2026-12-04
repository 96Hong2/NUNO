"""Vision 앞 물체 마스크의 빈틈을 바탕색 차이로 메운다.

팔과 몸 사이로 보이는 뒷머리처럼 Vision 이 사람 밖으로 빼 버린 자리를 되살린다. 인물 윤곽을 닫은(closing) 안쪽에서
바탕 분홍과 색이 뚜렷이 다른 화소만 인물로 더하고, 팔과 몸 사이로 보이는 바탕은 그대로 비운다.
사용: python refine-mask.py <base.jpg> <vision-mask.png> <mask.png> [<base.jpg> <vision-mask.png> <mask.png> ...]
"""

import sys

import numpy as np
from PIL import Image, ImageFilter

# 윤곽을 닫는 창 크기(화소, 홀수). 팔과 몸 사이 틈보다 넓어야 그 틈이 안쪽이 된다.
CLOSE_SIZE = 41
# 바탕색과의 RGB 거리가 이 값 아래면 바탕, 위 값부터 인물로 본다. 사이는 비율로 섞는다.
BG_NEAR, BG_FAR = 45.0, 85.0


def refine(base_path: str, vision_path: str, out_path: str) -> None:
    base = np.asarray(Image.open(base_path).convert("RGB")).astype(np.float32)
    vision = Image.open(vision_path).convert("L")
    if vision.size != (base.shape[1], base.shape[0]):
        raise SystemExit(f"크기가 다르다: {vision_path}")
    fg = np.asarray(vision).astype(np.float32) / 255
    # 바탕색은 위쪽 절반의 인물 밖 화소 중앙값이다. 아래쪽은 발 그림자가 있어 뺀다.
    top = base[: base.shape[0] // 2][fg[: base.shape[0] // 2] < 0.05]
    background = np.median(top, axis=0)
    distance = np.linalg.norm(base - background, axis=2)
    color = np.clip((distance - BG_NEAR) / (BG_FAR - BG_NEAR), 0, 1)
    solid = Image.fromarray(((fg > 0.5) * 255).astype(np.uint8))
    closed = solid.filter(ImageFilter.MaxFilter(CLOSE_SIZE)).filter(ImageFilter.MinFilter(CLOSE_SIZE))
    inside = np.asarray(closed).astype(np.float32) / 255
    alpha = np.maximum(fg, inside * color)
    Image.fromarray(np.round(alpha * 255).astype(np.uint8), mode="L").save(out_path, optimize=True)
    print(out_path)


def main() -> None:
    args = sys.argv[1:]
    if not args or len(args) % 3:
        raise SystemExit(__doc__)
    for index in range(0, len(args), 3):
        refine(*args[index : index + 3])


if __name__ == "__main__":
    main()
