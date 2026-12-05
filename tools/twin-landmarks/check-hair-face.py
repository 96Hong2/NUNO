"""다시 구운 헤어 칸 사진의 점, 마스크, 메이크업 자리가 새 사진과 맞는지 본다.

헤어 칸마다 아래를 확인하고, 하나라도 어긋나면 그 칸을 적고 종료 코드 1 을 낸다.
- `base.jpg`, `mask.png` 크기와 `landmarks.json` 의 `image` 가 트윈 기본 사진 크기와 같다.
- 얼굴 점이 기본 사진 얼굴 점을 닮음 변환으로 옮긴 것과 같다(얼굴 폭의 1% 안).
- 눈, 코, 입 둘레의 밝기 무늬가 기본 사진과 같다. 피부색 맞추기로 생긴 전체 밝기 차이는 빼고 잰다.
- 얼굴 윤곽 안쪽 점이 마스크 안(사람)에 있다.
- 앱이 쓰는 방식(얼굴 상자 비율)으로 옮긴 메이크업 사각이 닮음 변환으로 옮긴 사각과 4화소(덧그림 가장자리
  흐림 폭) 안에서 맞는다.

사용:
  uv run --python 3.12 --with numpy==2.5.5 --with pillow==13.0.0 --with opencv-python-headless==5.1.0.95 \
    python tools/twin-landmarks/check-hair-face.py apps/mobile/assets/twins [<헤어 칸을 읽을 다른 twins 폴더>]
"""

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
             152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
# 눈, 코, 입을 감싼 상자를 만드는 점. 머리카락이 덮지 않는 자리다.
FEATURES = [33, 133, 159, 145, 263, 362, 386, 374, 1, 4, 195, 61, 291, 0, 17, 13, 14]
POINT_TOLERANCE = 0.01
# 밝기 무늬 차이(0~255, 평균 절대 차이). 같은 얼굴은 JPEG 와 보간 차이만 남는다.
PATTERN_TOLERANCE = 8.0
RECT_TOLERANCE = 4.0


def face_box(face, size):
    pts = face[FACE_OVAL] * size
    left, top = pts.min(axis=0)
    right, bottom = pts.max(axis=0)
    return left, top, right - left, bottom - top


def move_rect(rect, a, b, size):
    """packages/twin 의 moveMakeupRect 와 같은 계산(사진 화소)."""
    sx, sy = b[2] / a[2], b[3] / a[3]
    left = b[0] + (rect["x"] * size[0] - a[0]) * sx
    top = b[1] + (rect["y"] * size[1] - a[1]) * sy
    return np.array([left, top, left + rect["width"] * size[0] * sx, top + rect["height"] * size[1] * sy])


def main():
    root = sys.argv[1]
    hair_root = sys.argv[2] if len(sys.argv) > 2 else root
    failures = []
    for twin in sorted(os.listdir(root)):
        base_dir = os.path.join(root, twin)
        base = np.asarray(Image.open(os.path.join(base_dir, "base.jpg")).convert("L")).astype(np.float32)
        size = np.array([base.shape[1], base.shape[0]], dtype=np.float64)
        with open(os.path.join(base_dir, "landmarks.json"), encoding="utf-8") as fp:
            base_face = np.array(json.load(fp)["face"])[:, :2]
        with open(os.path.join(base_dir, "makeup", "makeup.json"), encoding="utf-8") as fp:
            makeup = json.load(fp)
        for hair in sorted(os.listdir(os.path.join(hair_root, twin, "hair"))):
            name = f"{twin}/{hair}"
            d = os.path.join(hair_root, twin, "hair", hair)
            photo = np.asarray(Image.open(os.path.join(d, "base.jpg")).convert("L")).astype(np.float32)
            mask_img = Image.open(os.path.join(d, "mask.png"))
            with open(os.path.join(d, "landmarks.json"), encoding="utf-8") as fp:
                marks = json.load(fp)
            if photo.shape != base.shape or mask_img.size != tuple(size.astype(int)) or mask_img.mode != "L":
                failures.append(f"{name}: 사진 또는 마스크 크기")
                continue
            if [marks["image"]["width"], marks["image"]["height"]] != list(size.astype(int)):
                failures.append(f"{name}: landmarks.json image 크기")
            face = np.array(marks["face"])[:, :2]
            matrix, _ = cv2.estimateAffinePartial2D((base_face * size).astype(np.float32),
                                                    (face * size).astype(np.float32))
            moved = (base_face * size) @ matrix[:, :2].T + matrix[:, 2]
            face_w = np.ptp(moved[FACE_OVAL, 0])
            point_error = np.abs(moved - face * size).max() / face_w
            if point_error > POINT_TOLERANCE:
                failures.append(f"{name}: 얼굴 점이 기본 얼굴과 다름({point_error:.3f})")
            # 기본 사진을 헤어 칸 얼굴 자리로 옮겨 눈, 코, 입 상자 안 밝기를 견준다.
            warped = cv2.warpAffine(base, matrix, (int(size[0]), int(size[1])), flags=cv2.INTER_LINEAR)
            x0, y0 = np.floor(moved[FEATURES].min(axis=0)).astype(int)
            x1, y1 = np.ceil(moved[FEATURES].max(axis=0)).astype(int)
            diff = photo[y0:y1, x0:x1] - warped[y0:y1, x0:x1]
            color_error = float(np.mean(np.abs(diff - np.median(diff))))
            if color_error > PATTERN_TOLERANCE:
                failures.append(f"{name}: 눈, 코, 입 무늬가 기본 얼굴과 다름({color_error:.1f})")
            mask = np.asarray(mask_img)
            inside = [mask[int(round(y)), int(round(x))] > 127 for x, y in (face * size)[FEATURES]]
            if not all(inside):
                failures.append(f"{name}: 얼굴 점이 마스크 밖")
            a, b = face_box(base_face, size), face_box(face, size)
            worst = 0.0
            for item in makeup["items"]:
                r = item["rect"]
                app = move_rect(r, a, b, size)
                corners = np.array([[r["x"], r["y"]], [r["x"] + r["width"], r["y"] + r["height"]]]) * size
                exact = corners @ matrix[:, :2].T + matrix[:, 2]
                worst = max(worst, float(np.abs(app - exact.reshape(-1)).max()))
            if worst > RECT_TOLERANCE:
                failures.append(f"{name}: 메이크업 사각 어긋남({worst:.1f}px)")
            print(f"{name}: 점 {point_error:.4f}, 무늬 {color_error:.1f}, 메이크업 {worst:.2f}px")
    if failures:
        print("\n".join(failures))
        sys.exit(1)


if __name__ == "__main__":
    main()
