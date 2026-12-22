# 프리셋 트윈 점과 마스크 뽑기

프리셋 트윈 원본 기본 사진(`assets-source/twins/<키>/base-source.*`)에서 얼굴 점 478개, 몸 점 33개, 사람 마스크를 뽑아 앱 판 폴더 `apps/mobile/assets/twins/<키>/` 에 둔다. 마스크는 그 폴더의 `base.jpg` 크기로 줄인다. 확인 그림은 `docs/plans/evidence/T2/landmarks-<키>.png` 다. 앱과 `verify` 는 이 스크립트를 부르지 않는다.

## 준비

- 파이썬 3.12 가상 환경에 `requirements.txt` 를 설치한다. MediaPipe 휠이 3.15 를 공식 지원하지 않는다.
- 모델 파일 둘을 한 폴더에 받는다(저장소에 넣지 않는다).
  - `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task`
  - `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/latest/pose_landmarker_heavy.task`

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r tools/twin-landmarks/requirements.txt
```

## 실행

```bash
.venv/bin/python tools/twin-landmarks/extract.py --models <모델 폴더> \
  --out apps/mobile/assets/twins --check docs/plans/evidence/T2 \
  --twin yuna=assets-source/twins/yuna/base-source.png --twin harin=assets-source/twins/harin/base-source.jpg …
```

- 얼굴은 몸 점의 얼굴 영역을 잘라 512px 로 키운 뒤 찾는다. 전신 사진에서는 얼굴이 작아 그대로 넣으면 놓친다.
- 점을 못 찾은 트윈이 있으면 종료 코드 1 과 그 키를 낸다. 손으로 고친 값은 `docs/plans/plan_T2.md` 에 적는다.
- `landmarks.json` 좌표는 사진 폭과 높이를 1 로 둔 비율이고 원점은 왼쪽 위다.
- `landmarks.json` 의 `image` 는 앱 판 `base.jpg` 크기로 적는다. 원본 크기로 두면 트윈 그림 비율이 원본을 따라가 무대 옷 자리와 어긋난다.

## 마스크 다시 만들기 (Apple Vision)

`extract.py` 의 MediaPipe 마스크는 입력이 256px 이라 긴 머리의 몸 옆과 팔 뒤 머리카락을 덜 담는다. 그 자리가 무대에서
분홍과 섞여 흐리게 번진다. 앱에 넣는 `mask.png` 는 `extract.py` 를 돌린 뒤 아래 두 단계로 다시 만든다. macOS 14 이상에서 돈다.

1. `vision-mask.swift`: Vision 앞 물체 마스크(`VNGenerateForegroundInstanceMaskRequest`)를 `base.jpg` 크기로 뽑는다.
   `person` 을 주면 사람 분할(accurate)을 쓰지만 머리 끝이 연기처럼 번져 쓰지 않는다.
2. `refine-mask.py`: 팔과 몸 사이로 보이는 뒷머리처럼 Vision 이 뺀 자리를 바탕 분홍과의 색 차이로 메운다.

```bash
for dir in $(find apps/mobile/assets/twins -name base.jpg -exec dirname {} \;); do
  swift tools/twin-landmarks/vision-mask.swift foreground "$dir/base.jpg" "$dir/vision-mask.png"
  .venv/bin/python tools/twin-landmarks/refine-mask.py "$dir/base.jpg" "$dir/vision-mask.png" "$dir/mask.png"
  rm "$dir/vision-mask.png"
done
```

- 결과는 `base.jpg` 와 같은 크기의 8비트 흑백 PNG 다. 기본 칸과 헤어 샘플 칸 모두 같은 방법으로 만든다.
- 확인은 `e2e/twin-hair-edge.spec.ts` 가 한다. 루루 「일자 앞머리」 의 팔 뒤 머리카락 자리가 사진처럼 어두운지 본다.

## 헤어 칸 얼굴을 기본 얼굴로 맞추기

헤어 칸 사진은 헤어마다 따로 만든 그림이라 얼굴이 기본 사진과 다르다. `rebake-hair-face.py` 가 기본 사진 얼굴을 닮음 변환으로
헤어 칸 얼굴 자리에 맞춰 붙인다. 앞머리와 옆머리는 헤어 칸 것을 위에 두고, 이마와 미간도 헤어 칸 것을 쓴다.
홈 무대 사진(`assets-source/twins/<칸>/home-outfit.png`)도 트윈 기본 무대 사진의 얼굴로 같은 방법으로 맞춘다. 헤어 칸 `landmarks.json` 의 얼굴 점은
옮긴 기본 얼굴 점으로 바꾼다.

1. 원본 헤어 칸 폴더(`<트윈>/hair/<헤어>/` 의 `base.jpg`, `landmarks.json`, `mask.png` 와 `home-outfit.png`)를 저장소 밖에 복사해 둔다. 스크립트는 그 원본을 읽어 결과를
   저장소에 쓰므로 같은 원본으로 다시 돌려도 결과가 같다. 원본을 잃으면 git 기록에서 꺼낸다.
   옛 기록에서 홈 무대 사진의 이름은 `outfit.png` 다. `home-outfit.png` 로 바꿔 둔다.
2. 다시 굽고, 위 「마스크 다시 만들기」 로 헤어 칸 `mask.png` 를 다시 만든다.
3. 홈 무대 사진은 앱에 넣는 큰 그림으로 다시 만든다: `node assets-source/tools/home-outfit/make-home-outfit.mjs`.
4. `check-hair-face.py` 로 사진 크기, 얼굴 점, 눈, 코, 입 무늬, 마스크, 메이크업 사각을 확인한다.

```bash
PY="uv run --python 3.12 --with numpy==2.5.5 --with pillow==13.0.0 --with opencv-python-headless==5.1.0.95 python"
$PY tools/twin-landmarks/rebake-hair-face.py --source <원본 twins 폴더> --out apps/mobile/assets/twins \
  --outfits assets-source/twins \
  --check docs/plans/evidence/UX6/C
$PY tools/twin-landmarks/check-hair-face.py apps/mobile/assets/twins
```

- 비교 그림은 `face-<트윈>.jpg`(헤어 칸 사진), `outfit-face-<트윈>.jpg`(무대 사진)이고 한 줄이 기본, 옛, 새 얼굴이다.
- 확인 스크립트에 원본 폴더를 둘째 인자로 주면 옛 헤어 칸이 얼굴 점 검사에서 떨어지는 것을 볼 수 있다.
