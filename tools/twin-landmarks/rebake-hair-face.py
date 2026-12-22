"""헤어 칸 사진의 얼굴 안쪽을 트윈 기본 사진의 얼굴로 바꿔 다시 굽는다.

헤어 칸 사진은 헤어마다 따로 만든 그림이라 눈, 코, 입, 턱선이 기본 사진과 조금씩 다르다. 기본 사진 얼굴을
닮음 변환(이동, 회전, 균일 배율)으로 헤어 칸 얼굴 자리에 맞추고, 앞머리와 옆머리는 헤어 칸 것을 위에 둔다.
경계는 피부색 평균을 맞춘 뒤 라플라시안 피라미드로 섞어 지운다.

헤어 칸 `landmarks.json` 의 얼굴 점은 옮긴 기본 얼굴 점으로 바꾼다. 몸 점과 사진 크기는 그대로 둔다.
홈 무대 사진(`home-outfit.png`)도 같은 방법으로 트윈 기본 무대 사진의 얼굴로 맞춘다. 알파와 크기는 그대로 둔다.
원본 헤어 칸 사진은 `--source` 폴더에서 읽는다. 같은 원본으로 몇 번을 돌려도 결과가 같다.

사용:
  uv run --with numpy==2.5.5 --with pillow==13.0.0 --with opencv-python-headless==5.1.0.95 \
    python tools/twin-landmarks/rebake-hair-face.py --source <원본 twins 폴더> --out apps/mobile/assets/twins \
    --outfits assets-source/twins [--check <비교 그림 폴더>] [트윈 키 ...]
"""

import argparse
import json
import os

import cv2
import numpy as np
from PIL import Image, ImageDraw

# MediaPipe 얼굴 점 478개 중 얼굴 윤곽(이마 위에서 시계 방향).
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
             152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
# 피부색을 재는 두 볼 가운데 점. 볼 화장이 짙은 트윈이 있어 색 맞추기에만 쓴다.
CHEEKS = [50, 280, 205, 425, 117, 346]
# 두 눈, 콧방울, 입 둘레 점. 이 점들을 감싼 안쪽은 늘 기본 얼굴을 쓴다.
CORE = [33, 133, 263, 362, 159, 145, 386, 374, 130, 359, 98, 327, 2, 61, 291, 0, 17, 146, 375]
# 두 눈의 윗꺼풀 점. 이 선 위는 기본 눈썹만 옮긴다.
UPPER_LIDS = [159, 158, 160, 386, 385, 387]
# 윤곽 아래쪽(턱선)을 바깥으로 넓히는 비율(얼굴 폭 대비). 기본 턱선이 헤어 칸 턱선을 덮게 한다.
JAW_GROW = 0.06
# 두 눈썹 둘레 점.
LEFT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46]
RIGHT_BROW = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276]
# 피부보다 이만큼(L, 0~255) 어두우면 머리카락 후보다. 기본 사진은 옅은 앞머리 끝도 빼야 해 더 낮게 잡는다.
HAIR_DARKER = 38
BASE_HAIR_DARKER = 25
# 섞는 가장자리 흐림 폭(얼굴 폭 대비).
FEATHER = 0.035
PYRAMID_LEVELS = 4


def load(dir_path):
    image = np.asarray(Image.open(os.path.join(dir_path, "base.jpg")).convert("RGB"))
    with open(os.path.join(dir_path, "landmarks.json"), encoding="utf-8") as fp:
        marks = json.load(fp)
    return image, marks


def face_px(marks, size):
    w, h = size
    return np.array(marks["face"], dtype=np.float64)[:, :2] * [w, h]


def similarity(src, dst):
    """src 점을 dst 점에 맞추는 닮음 변환(2x3)."""
    matrix, _ = cv2.estimateAffinePartial2D(src.astype(np.float32), dst.astype(np.float32), method=cv2.LMEDS)
    return matrix


def apply(matrix, pts):
    return pts @ matrix[:, :2].T + matrix[:, 2]


def polygon_mask(shape, pts):
    mask = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(mask, [np.round(pts).astype(np.int32)], 255)
    return mask


def skin_l(lab, pts):
    values = [lab[int(round(y)), int(round(x)), 0] for x, y in pts]
    return float(np.median(values))


def hair_mask(image, oval, skin, darker):
    """얼굴 밖 머리와 이어진 어두운 화소. 눈썹과 눈동자는 얼굴 안에 따로 떨어져 있어 빠진다."""
    lab = cv2.cvtColor(image, cv2.COLOR_RGB2LAB)
    dark = (lab[..., 0].astype(np.float32) < skin - darker).astype(np.uint8)
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    count, labels = cv2.connectedComponents(dark, connectivity=8)
    outside = oval == 0
    touching = np.unique(labels[(dark > 0) & outside])
    hair = np.isin(labels, touching[touching > 0]).astype(np.uint8) * 255
    return cv2.dilate(hair, np.ones((3, 3), np.uint8))


def shaped_oval(oval_pts, face_w):
    """턱선 쪽을 넓힌 윤곽."""
    center = oval_pts.mean(axis=0)
    out = oval_pts.copy()
    for i, (x, y) in enumerate(oval_pts):
        direction = np.array([x, y]) - center
        direction /= np.linalg.norm(direction) + 1e-9
        if y > center[1]:
            out[i] = [x, y] + direction * face_w * JAW_GROW
    return out


def pyramid_blend(a, b, mask):
    """mask(0~1) 가 1 인 자리는 a, 0 인 자리는 b."""
    ga = [a.astype(np.float32)]
    gb = [b.astype(np.float32)]
    gm = [mask.astype(np.float32)]
    for _ in range(PYRAMID_LEVELS):
        ga.append(cv2.pyrDown(ga[-1]))
        gb.append(cv2.pyrDown(gb[-1]))
        gm.append(cv2.pyrDown(gm[-1]))
    out = ga[-1] * gm[-1][..., None] + gb[-1] * (1 - gm[-1][..., None])
    for level in range(PYRAMID_LEVELS - 1, -1, -1):
        size = (ga[level].shape[1], ga[level].shape[0])
        la = ga[level] - cv2.pyrUp(ga[level + 1], dstsize=size)
        lb = gb[level] - cv2.pyrUp(gb[level + 1], dstsize=size)
        m = gm[level][..., None]
        out = cv2.pyrUp(out, dstsize=size) + la * m + lb * (1 - m)
    return np.clip(out, 0, 255)


def rebake(base_img, base_face, hair_img, hair_face):
    """base_img 얼굴을 hair_img 얼굴 자리에 옮겨 붙인 사진, 옮긴 얼굴 점(화소), 닮음 변환, 섞은 비율."""
    h, w = hair_img.shape[:2]
    matrix = similarity(base_face, hair_face)
    moved = cv2.warpAffine(base_img, matrix, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT)
    moved_face = apply(matrix, base_face)

    oval_pts = moved_face[FACE_OVAL]
    face_w = np.ptp(oval_pts[:, 0])
    face_h = np.ptp(oval_pts[:, 1])
    region = polygon_mask(hair_img.shape, shaped_oval(oval_pts, face_w))

    hair_lab = cv2.cvtColor(hair_img, cv2.COLOR_RGB2LAB)
    moved_lab = cv2.cvtColor(moved, cv2.COLOR_RGB2LAB)
    hair_skin = skin_l(hair_lab, hair_face[CHEEKS])
    moved_skin = skin_l(moved_lab, moved_face[CHEEKS])
    hair_oval = polygon_mask(hair_img.shape, hair_face[FACE_OVAL])
    moved_oval = polygon_mask(hair_img.shape, oval_pts)
    keep_hair = cv2.max(
        hair_mask(hair_img, hair_oval, hair_skin, HAIR_DARKER),
        hair_mask(moved, moved_oval, moved_skin, BASE_HAIR_DARKER),
    )
    # 눈, 코, 입을 감싼 안쪽은 그림자가 머리카락과 이어져 보여도 늘 기본 얼굴을 쓴다.
    core = polygon_mask(hair_img.shape, cv2.convexHull(moved_face[CORE].astype(np.float32))[:, 0])
    keep_hair[core > 0] = 0
    region = cv2.bitwise_and(region, cv2.bitwise_not(keep_hair))

    # 윗꺼풀 위로는 기본 눈썹 자리만 옮긴다. 이마와 미간은 헤어 칸 것을 써서 옅은 앞머리 끝이
    # 기본 얼굴과 섞여 얼룩이 되지 않게 한다. 앞머리가 눈썹을 덮으면 위 머리카락 판정이 그 자리를 뺀다.
    lid_y = int(round(min(moved_face[UPPER_LIDS, 1].min(), hair_face[UPPER_LIDS, 1].min()) - face_h * 0.015))
    brows = np.zeros(hair_img.shape[:2], np.uint8)
    for idx in (LEFT_BROW, RIGHT_BROW):
        cv2.fillPoly(brows, [np.round(cv2.convexHull(moved_face[idx].astype(np.float32))).astype(np.int32)], 255)
    brows = cv2.dilate(brows, np.ones((3, 3), np.uint8))
    region[:lid_y] = cv2.bitwise_and(region[:lid_y], brows[:lid_y])

    # 피부색 평균만 헤어 칸 쪽으로 옮긴다. 눈, 입 색은 비율로 함께 움직인다.
    shift = np.zeros(3, np.float32)
    for c in range(3):
        a = np.median([hair_lab[int(round(y)), int(round(x)), c] for x, y in hair_face[CHEEKS]])
        b = np.median([moved_lab[int(round(y)), int(round(x)), c] for x, y in moved_face[CHEEKS]])
        shift[c] = a - b
    adjusted_lab = np.clip(moved_lab.astype(np.float32) + shift, 0, 255).astype(np.uint8)
    adjusted = cv2.cvtColor(adjusted_lab, cv2.COLOR_LAB2RGB)

    sigma = max(1.0, face_w * FEATHER)
    soft = cv2.GaussianBlur(region.astype(np.float32) / 255, (0, 0), sigma)
    # 흐림이 머리카락 위로 번지지 않게 머리카락 자리는 다시 0 으로 누른다.
    soft *= 1 - cv2.GaussianBlur(keep_hair.astype(np.float32) / 255, (0, 0), 1.0)
    out = pyramid_blend(adjusted, hair_img, soft)
    # 섞을 자리 밖은 원본 화소를 그대로 둔다.
    reach = cv2.GaussianBlur(region.astype(np.float32) / 255, (0, 0), sigma * 4) > 0.002
    result = np.where(reach[..., None], out, hair_img).astype(np.uint8)
    return result, moved_face, matrix, reach


def rebake_photo(base_img, base_marks, hair_img, hair_marks):
    """헤어 칸 base.jpg 를 다시 굽고 얼굴 점을 옮긴 얼굴 점으로 바꾼 landmarks 를 낸다."""
    h, w = hair_img.shape[:2]
    base_face = face_px(base_marks, (base_img.shape[1], base_img.shape[0]))
    result, moved_face, matrix, _ = rebake(base_img, base_face, hair_img, face_px(hair_marks, (w, h)))
    new_marks = dict(hair_marks)
    z = np.array(base_marks["face"], dtype=np.float64)[:, 2:3] * np.sqrt(abs(np.linalg.det(matrix[:, :2])))
    norm = moved_face / [w, h]
    new_marks["face"] = [[round(float(x), 5), round(float(y), 5), round(float(zz), 5)]
                         for (x, y), (zz,) in zip(norm, z)]
    return result, new_marks


OUTFIT = "home-outfit.png"


def load_outfit(dir_path):
    """홈 무대 사진을 흰 바탕에 얹은 RGB 와 원래 RGBA. 얼굴 맞추기는 흰 바탕 RGB 로 하고 저장은 원래 RGBA 위에 한다."""
    rgba = np.asarray(Image.open(os.path.join(dir_path, OUTFIT)).convert("RGBA"))
    alpha = rgba[..., 3:4].astype(np.float32) / 255
    rgb = rgba[..., :3].astype(np.float32) * alpha + 255 * (1 - alpha)
    return np.round(rgb).astype(np.uint8), rgba


def put_back_outfit(composited, reach, original):
    """흰 바탕에서 다시 구운 화소를 원래 RGBA 에 되돌린다.

    섞은 자리 밖은 원래 RGBA 를 그대로 둔다. 흰 바탕 RGB 를 그대로 저장하면 반투명 가장자리에 알파가 두 번 걸린다.
    섞은 자리 안은 흰 바탕을 걷어 낸다(알파가 0 인 화소는 원래 색을 둔다).
    """
    out = original.copy()
    alpha = original[..., 3:4].astype(np.float32) / 255
    unmixed = (composited.astype(np.float32) - 255 * (1 - alpha)) / np.maximum(alpha, 1e-6)
    unmixed = np.clip(np.round(unmixed), 0, 255).astype(np.uint8)
    inside = reach & (original[..., 3] > 0)
    out[..., :3][inside] = unmixed[inside]
    return out


def outfit_face(photo, photo_face, outfit):
    """같은 트윈 같은 머리의 사진 얼굴 점을 무대 사진 얼굴 자리로 옮긴다.

    무대 사진은 사진을 줄인 크기로 따로 만든 그림이라 얼굴이 조금 비켜나 있다. 줄인 배율에서 시작해
    얼굴 둘레 밝기를 ECC 로 맞춘 아핀 변환으로 점을 옮긴다.
    """
    scale = outfit.shape[1] / photo.shape[1]
    small = cv2.resize(photo, (outfit.shape[1], outfit.shape[0]), interpolation=cv2.INTER_AREA)
    guess = photo_face * scale
    mask = cv2.dilate(polygon_mask(outfit.shape, guess[FACE_OVAL]), np.ones((9, 9), np.uint8))
    warp = np.eye(2, 3, dtype=np.float32)
    template = cv2.cvtColor(outfit, cv2.COLOR_RGB2GRAY).astype(np.float32)
    moving = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY).astype(np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6)
    _, warp = cv2.findTransformECC(template, moving, warp, cv2.MOTION_AFFINE, criteria, mask, 3)
    # warp 는 무대 사진 좌표를 줄인 사진 좌표로 보낸다. 점은 그 반대로 옮긴다.
    inverse = cv2.invertAffineTransform(warp)
    return apply(inverse, guess)


def crop(image, center, size):
    cx, cy = center
    box = (int(cx - size / 2), int(cy - size / 2), int(cx + size / 2), int(cy + size / 2))
    return Image.fromarray(image).crop(box).resize((360, 360), Image.LANCZOS)


def check_sheet(path, twin, rows):
    """한 줄에 기본 얼굴, 옛 헤어 칸 얼굴, 새 헤어 칸 얼굴을 놓는다."""
    sheet = Image.new("RGB", (360 * 3, 380 * len(rows)), "white")
    draw = ImageDraw.Draw(sheet)
    for i, (name, base_crop, old_crop, new_crop) in enumerate(rows):
        y = i * 380
        draw.text((6, y + 4), f"{twin} / {name}: base | old | new", fill="black")
        for j, tile in enumerate((base_crop, old_crop, new_crop)):
            sheet.paste(tile, (360 * j, y + 20))
    sheet.save(path, quality=88)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, help="원본 twins 폴더(헤어 칸 원본 사진과 점)")
    parser.add_argument("--out", required=True, help="결과를 쓸 twins 폴더")
    parser.add_argument("--outfits", required=True, help="홈 무대 사진(home-outfit.png)을 두는 twins 폴더. 결과를 여기 쓴다")
    parser.add_argument("--check", help="비교 그림 폴더")
    parser.add_argument("twins", nargs="*")
    args = parser.parse_args()
    twins = args.twins or sorted(os.listdir(os.path.join(args.source)))
    for twin in twins:
        base_img, base_marks = load(os.path.join(args.out, twin))
        base_face = face_px(base_marks, (base_img.shape[1], base_img.shape[0]))
        base_outfit, _ = load_outfit(os.path.join(args.outfits, twin))
        base_outfit_face = outfit_face(base_img, base_face, base_outfit)
        hair_root = os.path.join(args.source, twin, "hair")
        rows = []
        outfit_rows = []
        for hair in sorted(os.listdir(hair_root)):
            hair_img, hair_marks = load(os.path.join(hair_root, hair))
            hair_outfit, hair_rgba = load_outfit(os.path.join(hair_root, hair))
            if hair_img.shape != base_img.shape:
                raise SystemExit(f"사진 크기가 다르다: {twin}/{hair}")
            result, new_marks = rebake_photo(base_img, base_marks, hair_img, hair_marks)
            dest = os.path.join(args.out, twin, "hair", hair)
            outfit_dest = os.path.join(args.outfits, twin, "hair", hair)
            Image.fromarray(result).save(os.path.join(dest, "base.jpg"), quality=90, subsampling=2)
            with open(os.path.join(dest, "landmarks.json"), "w", encoding="utf-8") as fp:
                json.dump(new_marks, fp, ensure_ascii=False)

            # 홈 무대 사진도 트윈 기본 무대 사진의 얼굴로 맞춘다. 알파와 섞은 자리 밖 화소는 원래 것을 쓴다.
            hair_outfit_face = outfit_face(hair_img, face_px(hair_marks, (hair_img.shape[1], hair_img.shape[0])),
                                           hair_outfit)
            outfit_result, _, _, reach = rebake(base_outfit, base_outfit_face, hair_outfit, hair_outfit_face)
            rgba = put_back_outfit(outfit_result, reach, hair_rgba)
            Image.fromarray(rgba, mode="RGBA").save(os.path.join(outfit_dest, OUTFIT), optimize=True)
            print(f"{twin}/{hair}")
            if args.check:
                hair_face = face_px(hair_marks, (hair_img.shape[1], hair_img.shape[0]))
                size = np.ptp(base_face[:, 0]) * 1.9
                rows.append((hair, crop(base_img, base_face.mean(0), size),
                             crop(hair_img, hair_face.mean(0), size),
                             crop(np.asarray(Image.open(os.path.join(dest, "base.jpg"))), hair_face.mean(0), size)))
                outfit_size = np.ptp(base_outfit_face[:, 0]) * 1.9
                new_outfit, _ = load_outfit(outfit_dest)
                outfit_rows.append((hair, crop(base_outfit, base_outfit_face.mean(0), outfit_size),
                                    crop(hair_outfit, hair_outfit_face.mean(0), outfit_size),
                                    crop(new_outfit, hair_outfit_face.mean(0), outfit_size)))
        if args.check and rows:
            os.makedirs(args.check, exist_ok=True)
            check_sheet(os.path.join(args.check, f"face-{twin}.jpg"), twin, rows)
            check_sheet(os.path.join(args.check, f"outfit-face-{twin}.jpg"), f"{twin} outfit", outfit_rows)


if __name__ == "__main__":
    main()
