# 디스플레이 디자인 조절 안내

디스플레이 화면(`/display`, `/display/<방>`, `/display/demo`)의 색·크기·위치·문구·모양을 바꾸는 방법이다. 화면이 어떻게 동작하는지(인식, 캐릭터가 묻는 규칙, 방)는 [CREATIVE_DISPLAY.md](CREATIVE_DISPLAY.md)에 있다.

화면 구조와 SVG는 `server/app/display.html`, 디자인 값은 `server/app/static/display/display.css`, 문구는 `messages.js`에 있다. 이 파일들은 **저장하고 브라우저를 새로고침하면 바로 바뀐다**. Python 라우터를 수정하거나 이번 파일 분리 변경을 처음 적용할 때는 서버를 재시작한다.

## 바꿔 보면서 확인하기

1. 서버를 직접 연 터미널에서 띄운다.
   - Mac: `cd server && ./run.sh`
   - 음악 분석 라이브러리(librosa)가 없는 PC에서는 디스플레이 부분만:
     ```
     cd server
     python -c "import uvicorn; from fastapi import FastAPI; from app.projection import router; a=FastAPI(); a.include_router(router); uvicorn.run(a, host='127.0.0.1', port=8000)"
     ```
2. `http://localhost:8000/display/demo?intervention=auto`를 연다. 카메라 없이 가상 댄서가 춤을 춘다. 시작 후 30초쯤 안에 캐릭터가 궤도를 돌다 내려앉아 묻고, O로 답하고, 제안을 시도하는 흐름이 한 번 돈다.
3. 키: `F12` 버튼 바(EN/KO, Demo, Moves, 효과 칩. 열 때마다 숨은 채로 시작하고, 바의 "Close · F12"로도 닫는다. F12가 브라우저 개발자 도구 대신 이 바를 연다. 개발자 도구는 `Ctrl+Shift+I`), `L` 라벨(패널을 접었을 때 오른쪽 끝의 "Labels" 탭으로도), `D` 디버그 창(열 때마다 닫힌 채로 시작하고, 창의 "Close"로도 닫는다), `V` 음성(아래), `Y`/`N` 대답.
4. 개발자 도구(`Ctrl+Shift+I`)에서 `:root`의 값을 바꿔 보고, 마음에 드는 값을 파일에 옮겨 적으면 편하다.

## 디자인 값 (`static/display/display.css` 맨 위 `Design values` 블록)

- 크기와 위치는 **Figma 1280×720 프레임 기준 px**이다. Figma에서 읽은 숫자를 그대로 넣으면 화면 크기에 맞게 늘거나 줄어든다.
- 화면이 16:9가 아니어도 8, 라벨, 캐릭터, 말풍선이 있는 16:9 그림은 늘어나지 않고 화면 가운데에 놓인다. 제목, 오른쪽 패널과 그 탭, 버튼 바는 그 그림이 아니라 **실제 화면 끝**에서 같은 여백만큼 떨어진다(`display.css`의 `--edge-x`, `--edge-y`: 그림과 화면 끝 사이의 틈. 16:9 화면에서는 0이라 자리가 같다).
- 색은 `#rrggbb`, 투명도가 필요하면 `#rrggbbaa`.
- 위치 값 여러 개는 공백으로 구분한다(예: `513 178 420 124`).

### 배경

| 값 | 기본 | 뜻 |
|---|---|---|
| `--bg-center` / `--bg-inner` / `--bg-outer` / `--bg-edge` | `#282244` / `#221d3d` / `#1e1936` / `#1a1730` | 가운데에서 가장자리로 어두워지는 배경 |
| `--font` | Manrope, Pretendard, … | 글꼴 |

### 8

| 값 | 기본 | 뜻 |
|---|---|---|
| `--eight-used` / `--eight-middle` / `--eight-unused` | `#ffd2ff` / `#aea5fe` / `#5c77fd` | 많이 쓴 부위(핑크) / 고르게 쓴 부위 / 안 쓴 부위(파랑) |
| `--eight-full-at` | `.15` | 민감도. 고른 비율(25%)보다 이만큼 많거나(40%) 적으면(10%) 완전한 핑크·파랑. 작을수록 민감 |
| `--eight-now` | `.7` | 최근 4초를 섞는 비율(1이면 4초만, 0이면 30초만). 높을수록 빠르지만 깜빡이듯 바뀐다 |
| `--eight-fade` | `.6` | 한 색에서 다음 색으로 넘어가는 시간(초) |
| `--eight-opacity` | `.8` | 8 색의 진하기(배경의 빛이 살짝 섞여 보인다). 8 자체는 불투명하게 보인다: 뒤로 지나가는 캐릭터·잔상·꼬리·반짝이는 8에 가려진다(8의 윤곽만큼 지운다. 8의 두 구멍으로는 보인다) |
| `--eight-shadow-dark` / `--eight-shadow-light` | `#00000033` / `#ffffff4d` | 8 바깥에만 지는 두 그림자의 색: 오른쪽 아래로 진 어두운 그림자, 바로 아래의 밝은 그림자. 거리와 번짐은 `display.html`의 `#eight-shadows` 필터에 있다(Figma 값) |
| `--eight-idle-opacity` | `.6` | 아무도 인식되지 않을 때의 흐린 정도 |

**색이 바뀌는 방식**: 8의 네 모서리가 팔다리 하나씩이다(위가 팔, 아래가 다리, 화면이 거울이라 댄서의 왼쪽이 화면 왼쪽). 각 팔다리가 팔다리 전체 움직임에서 차지한 비율로 색이 정해진다. 충분히 보이지 않은 부위는 "안 씀"이 아니므로 파랑이 아니라 중간색이다. 아무도 없을 때는 디자인 그대로(위 핑크, 아래 파랑) 흐리게 보인다.

**색을 더 빠르게**: `--eight-now`를 0.85~1로, `--eight-fade`를 0.3 정도로 낮춘다. 4초라는 길이는 인식 코드의 8카운트 창(`app/src/tracking/config.ts`의 `'8count_s'`)이고 "시도했어요" 판단에도 쓰이므로 바꾸지 않는 편이 좋다.

### 제목

왼쪽 위의 "8-Body Heatmap / • Live Feedback"(Figma 시안 그대로, 한국어 화면은 둘째 줄만 "실시간 피드백"). 글자는 `TEXT.*.heading`에 있다.

| 값 | 기본 | 뜻 |
|---|---|---|
| `--title-x` / `--title-y` | `42` / `50` | 제목이 시작하는 곳(화면 왼쪽·위 끝에서) |
| `--title-size` / `--title-sub-size` | `40` / `22` | 첫 줄 / 둘째 줄 글자 크기 |
| `--title-color` / `--title-glow` / `--title-dot` | `#ffffff` / `#ffffff59` / `#c6c3ff` | 글자 / 은은한 빛 / 둘째 줄 앞의 점 |

### 음성 (`V`)

캐릭터가 말풍선의 제안 한 줄을 소리 내어 읽는다(ElevenLabs, 디스플레이 컴퓨터 스피커). 제안이 오면 소리를 바로 받아 두고 말풍선이 뜰 때 한 번 재생하며, 말풍선이 닫히거나 바뀌면 멈춘다. 화면 언어 그대로 읽고, 세부 줄·이유·"…" 질문·디버그 알림은 읽지 않는다. `V` 키와 버튼 바의 "Voice · V"(한국어 "음성 · V")로 켜고 끄며 브라우저마다 기억한다(`eight.voice`, 처음엔 켜짐). 키는 `server/.env`의 `ELEVENLABS_API_KEY`(서버만 읽는다), 목소리·모델은 `ELEVENLABS_VOICE_ID`·`ELEVENLABS_MODEL_ID`로 바꾼다(비우면 George, `eleven_v4_turbo`). 서버는 `POST /projection/speech/{room}`으로 그 방의 지금 제안만 읽어 주고(제안 하나에 문장 둘까지), 만든 소리는 `server/data/speech-cache/`에 300개까지 둔다. 브라우저는 페이지를 한 번 누르기 전엔 소리를 막을 수 있다: 디버그 창 Voice 줄이 "blocked"면 화면을 한 번 클릭한다(키오스크는 `--autoplay-policy=no-user-gesture-required`로 띄우면 처음부터 나온다). 실패해도 말풍선은 그대로다.

### 장르별 제안

유저 테스트 진행자가 디버그 창(`D`)의 Genre(또는 "Open analysis inspector" → User test 패널의 Genre)에서 참가자의 장르(락킹·왁킹·걸스·힙합)를 고르면, 춤에서 그 장르에 맞는 근거가 보일 때 AI 제안이 그 장르 동작 문장으로 바뀐다(예: 락킹 + 팔 sharp 반복 → "포인트로 방향을 콕 찍어 볼까요?"). 언제·어떤 상황에서 제안할지는 그대로 성원님 규칙(`study.py`, `eligibility.py`, `decision.py`)이고, 문장만 바뀐다(`display/genre.py`). 관찰 한마디(세부 줄)는 빼고 제안 문장만 보이고 읽는다. 원래 문장은 "왜?" 이유 끝에 남는다. 줄마다 동작 조건을 붙일 수 있다(`[팔·sharp·반복]`): 서버가 최근 90초 동안 카메라가 본 춤(끝의 멈춘 시간은 뺌, `display/movement_facts.py`)을 몇 단어로 요약해, 조건이 다 맞는 줄이 있으면 그 장르 문장을 말하고(조건 많은 줄부터), 맞는 줄이 없으면 일반 제안을 그대로 말한다. 맞는 줄은 다 쓸 때까지 같은 문장을 다시 쓰지 않는다. 무엇이 맞았는지는 "왜?" 이유 끝에 나온다. 조건 단어의 뜻은 `server/genres/README.md`. 장르를 바꾸면 처음부터. 문장은 `server/genres/`의 장르별 텍스트 파일(`[팔] 한국어 | English`, 사용법은 그 폴더의 README)에서 고치며, 저장하면 다음 제안부터 반영된다. 장르는 방(room)에 남고 "None"으로 끈다.

### 라벨 (`L`)

Figma 시안(Main_explanation)대로 팔다리 네 곳의 이름이 보인다(Left Arm, Right Arm, Left Leg, Right Leg). 8 위의 점에서 비스듬한 선이 나와 꺾인 뒤 이름 밑으로 이름 길이만큼 이어진다. 이름은 팔은 선 위, 다리는 선 아래에 놓인다. 선을 사이에 두고 이름 건너편에는 그 팔다리를 얼마나 썼는지(%)가 작고 흐리게 보인다(팔은 선 아래, 다리는 선 위, 이름과 같은 쪽 끝에 맞춤). 이 숫자는 8의 색을 정하는 값과 같아서(`limbShares`, 네 팔다리 합 100%) 분홍인 팔다리일수록 숫자가 크다. 그 팔다리의 값이 없으면(아무도 인식되지 않음, 타임라인에 그 팔다리가 없음) 숫자를 비운다. 동작·세부·덜 쓴 곳 같은 글자와 몸통 라벨은 시안에 없어서 뺐다. 라벨과 패널은 따로 움직인다. 패널이 열려 있으면 오른쪽 라벨이 그 밑으로 지나가고, 패널을 접으면(`M`) 보인다. 라벨은 `L` 키, 버튼 바의 "Labels · L", 그리고 화면 오른쪽 끝 "Music layers" 탭 바로 아래의 "Labels" 탭(한국어 "라벨")으로 켜고 끈다. 셋은 같은 상태를 보이고, 켜졌는지는 브라우저마다 기억한다(`eight.labels`). 탭은 켜져 있으면 글자가 밝고 앞의 점에 제목 점 색이 들어온다.

| 값 | 기본 | 뜻 |
|---|---|---|
| `--label-name-size` / `-color` | `15` / `#ffffff` | 부위 이름(Left Arm) |
| `--label-line-color` / `-width` | `#ffffff8c` / `1` | 지시선 |
| `--label-dot-color` / `-size` | `#f1edff` / `2.5` | 8 위의 점 |
| `--label-arm-l`, `--label-arm-r`, `--label-leg-l`, `--label-leg-r` | 예: `513 222 420 163` | **8 위 점의 x y**, 그다음 **선이 꺾이는 곳의 x y**. 꺾이는 곳이 점보다 왼쪽이면 선과 이름이 왼쪽으로 자란다 |
| `--label-name-offset` | `-7 21` | 이름의 글자 기준선이 선에서 떨어진 거리: 팔(선 위), 다리(선 아래) |
| `--label-pct-size` / `-color` | `13` / `#ffffffa6` | 사용 비율(34%): 이름보다 작고 흐리게 |
| `--label-pct-offset` | `17 -7` | 사용 비율의 글자 기준선이 선에서 떨어진 거리: 팔(선 아래), 다리(선 위). 이름의 건너편 |

### 캐릭터와 궤도

| 값 | 기본 | 뜻 |
|---|---|---|
| `--character-stretch` / `--character-squash` | `.1` / `.25` | 밀고 나갈 때 늘어나는 정도 / 멈출 때 눌리는 정도(배수). 작을수록 표정이 몸 밖으로 튀지 않는다 |
| `--character-swing` | `12` | 몸이 진행 방향 뒤로 휘는 최대 각도(도) |
| `--character-head-tilt` | `1` | 머리도 몸의 휨만큼 같이 기우는 비율(0~1). 1이면 머리와 꼬리가 한 덩어리로 기운다 |
| `--character-tail-follow` | `.8` | 꼬리 끝이 머리를 따라오는 단단함(0~1). 관절이 목(140)에서 끝(`30 + 110 × 값`)까지 고르게 바뀐다 |
| `--character-curl` | `1` | 몸이 쉼표처럼 굽는 정도(배수) |
| `--character-wave` | `0` | 관절을 따라 헤엄치듯 흐르는 물결(배수) |
| `--character-ripple` | `.2` | 몸 가장자리가 일렁이는 정도(배수) |
| `--character-comet-length` | `1.2` | 별똥별 꼬리의 길이(배수) |
| `--character-sparkles` | `.05` | 반짝이의 양(배수) |
| `--character-sparkle-speed` / `-life` / `-size` | `.8` / `.55` / `1.05` | 반짝이가 튀어 나가는 속도 / 남는 시간 / 크기(배수) |
| `--character-sparkle-stars` | `0` | 반짝이 중 네 갈래 별 모양의 비율(0~1) |
| `--character-afterimage-length` | `.6` | 잔상이 남는 시간(배수). 잔상 사이 간격은 v12 그대로라, 짧을수록 개수가 준다(1.2면 9개, .6이면 5개) |
| `--character-afterimage-size` | `.7` | 잔상의 크기(배수). 잔상은 꼬리 끝이 있던 자리(궤도 선 위)를 향해 줄어든다 |
| `--orbit` | `652.5 390 491.5 56 -18.18 14` | 궤도: 중심 x y, 반지름 x y, 기울기(도), 한 바퀴 걸리는 초 |
| `--orbit-home` | `2.5` | 제안을 읽는 동안 멈추는 궤도 위의 고정 지점(라디안). 꼬리 끝이 여기 선다 |
| `--orbit-line-color` / `--orbit-line-width` | `#dcd8ff` / `1.4` | 궤도 선의 색 / 굵기. 굵기 `0`이면 선을 그리지 않는다 |
| `--orbit-line-near` / `--orbit-line-far` | `.75` / `.4` | 궤도 선의 가까운 쪽 반(8 앞) / 먼 쪽 반(8 뒤)의 진하기. 먼 쪽 반은 시안처럼 8에 가려진다(8 뒤를 지나는 캐릭터와 같이. 8의 두 구멍으로는 보인다) |

캐릭터 값은 비교 페이지에서 직접 골랐다(`docs/superpowers/specs/2026-12-07-character-motion-tuning-design.md`). 값이 `display.css`에 없으면 v12 시안의 움직임 그대로다.

**캐릭터의 움직임**: 캐릭터는 물방울 모양 유령이고, `character.js`가 캔버스 두 장에 그린다. 시안(Main_explanation)처럼 꼬리 끝으로 궤도 선을 타고 다닌다. 머리는 그 위로 서고, 둥실 떠다니는 흔들림은 선을 따라서는 그대로, 선에서 벗어나는 쪽으로는 4분의 1만 움직여 꼬리가 선에서 떨어지지 않는다. 별똥별 꼬리와 잔상도 꼬리 끝이 지나간 선 쪽으로 가늘어진다. 궤도의 먼 쪽 반은 8 뒤 캔버스(`#character-back`), 가까운 쪽 반은 8 앞 캔버스(`#character-front`)다. 궤도 선도 같은 두 캔버스에 지금 기울기대로 그린다(시안처럼 먼 쪽 반은 8 뒤, 가까운 쪽 반은 8 앞). 3초마다 부드럽게 밀고 나가는 리듬으로 돌고(평균 한 바퀴 `--orbit`의 마지막 값, 14초), 밀 때마다 몸이 늘어나고 휜다. 제안이 오면 궤도를 따라 말하기 지점(`--orbit-home`)까지 최대 2초 동안 이동해 멈추고, 그때 말풍선이 머리 위에 뜬다. 응답 표시가 끝나면 다시 돈다. 크기와 위치는 모두 1280×720 프레임에 비례한다.

**궤도의 기울기**: 8의 색과 같은 비율(저장된 타임라인·최근 테이크·프로젝트 녹화가 있으면 그것, 없으면 지금 춤)을 읽어, 많이 쓴 대각선 쪽으로 기운다. 오른팔+왼다리 비율에서 왼팔+오른다리 비율을 뺀 값 `d`가 0.4 이상이면 −30°, −0.4 이하면 +30°, 그 사이는 비례한다(`static/display/character-math.js`의 `targetTilt`). 아무도 없으면 디자인의 기울기 −18.18°다. 기울기는 1.2초쯤에 걸쳐 따라가고, 말하는 동안에는 멈춘다(말풍선이 캐릭터에서 떨어지지 않게). 한 팔이나 다리가 안 보인 저장 기록에서는 그 부위를 고른 비율(25 %)로 친다.

**효과 칩**(버튼 바의 잔상, 별똥별 꼬리, 반짝이): 누를 때마다 직전 자리 → 꼬리 → 끄기 순서로 바뀐다. 직전 자리는 캐릭터가 지나간 자리에 몸 전체 모양으로, 꼬리는 꼬리 끝에서 나온다. 기본은 셋 다 직전 자리다(반짝이가 꼬리 끝에서 나오면 도화선처럼 보여서 몸 주변으로 옮겼다). 고른 것은 브라우저마다 기억한다(`localStorage`의 `eight.fx`).

**움직임 줄이기** 설정에서는 효과 없이 말하기 지점에 멈춘 그림 한 장만 그리고 돌지 않는다. 기울기가 3° 넘게 바뀔 때만 그 그림을 다시 그린다.

### 말풍선

| 값 | 기본 | 뜻 |
|---|---|---|
| `--bubble-gap` | `8` | 말풍선과 캐릭터 사이 |
| `--bubble-font-size` / `--bubble-text-color` | `19` / `#ffffff` | 글자 |
| `--bubble-max-width` | `282` | 이보다 길면 두 줄로 |
| `--bubble-padding-y` / `-x` | `14` / `28` | 안쪽 여백 |
| `--bubble-color-1` / `-2` / `-3` | `#aaa6d6` / `#a2b2de` / `#c6a3cf` | 왼쪽 위에서 오른쪽 아래로 가는 그라데이션(꼬리까지 이어진다) |
| `--bubble-tail-width` / `-height` | `18` / `12` | 꼬리 크기 |
| `--ask-width` / `--ask-height` | `92` / `40` | 물을 때의 "…" 말풍선 크기 |
| `--ask-dot-size` / `--ask-badge-size` | `9` / `16` | 점 세 개(O를 1초 유지할 때마다 하나씩 켜진다), 오른쪽 위 흰 점 |

### 안내 문구와 기타

| 값 | 기본 | 뜻 |
|---|---|---|
| `--notice-y` | `12` | "3초 동안 가만히 서 주세요" 등의 위쪽 거리 |
| `--notice-font-size` / `--notice-sub-size` | `24` / `14` | 큰 글자 / 작은 설명 |
| `--notice-bg` | `#2a2450dd` | 안내 배경 |
| `--ink` / `--muted` / `--line` / `--panel` | | 버튼 바와 디버그 창 |

버튼 바는 `F12`를 누를 때만 뜨고(마우스를 움직여도 뜨지 않는다. 마우스가 멈추면 커서만 숨는다), 패널 카드의 아래쪽에 카드와 같은 폭으로 겹쳐 뜬다(카메라 칸 위). 패널을 접어도 같은 자리라 8을 가리지 않는다.

### 오른쪽 패널 (`M`)

폰의 레이어 목록(`CompactLayerMixer`)을 어두운 색으로 옮긴 카드다(Figma 시안 display_layout). 위에서부터 제목, 레이어 행, 카메라 칸 순서다(곡 이름·재생 위치·마스터 볼륨 줄은 두지 않는다). 보기 전용이라 여기서는 소리를 바꿀 수 없고, 폰에서 바꾸면 따라 바뀐다. 화면 오른쪽 끝의 "Music layers" 탭(한국어 "음악 레이어")이 패널을 켜고 끄는 버튼이다. 라벨 탭처럼, 패널이 열려 있으면 탭 글자가 밝고 앞의 점에 불이 들어온다. `M` 키도 같다. 그 탭 바로 아래(10 프레임 px)에 라벨을 켜고 끄는 "라벨" 탭이 같은 모양으로 붙는다. 두 탭은 패널의 오른쪽 여백(41 프레임 px) 안에 들어가서 패널이 열려 있어도 늘 보인다. 패널은 맥 Dock의 지니 효과처럼 탭에서 흘러나오고 탭으로 빨려 들어간다(`genie.js`, `genie-math.js`): 움직이는 동안 패널을 세로 띠 24개로 나눠 탭 쪽으로 좁아지는 깔때기 모양으로 휘고, 탭 가운데를 넘어간 부분은 보이지 않는다. 움직이는 중에 다시 누르면 그 자리에서 되돌아간다. 움직이는 동안의 띠는 뒤 장면을 흐리지 않는다(카드 색은 같다). 운영체제에서 움직임 줄이기를 켜 두면 바로 열리고 닫힌다. 접었는지는 브라우저마다 기억한다(`localStorage`의 `eight.panel`). 패널 위에서 마우스로 끌어도 글자가 선택되지 않는다. 목록이 칸보다 길면 아래에 더 있는 동안만 맨 아래 24 프레임 px가 살짝 흐려진다(맨 아래 끝에서 40%까지). 끝까지 내리면 흐림이 사라져 마지막 행이 또렷하다. 폰에 곡이 열려 있지 않으면 목록 자리에 "폰에서 곡을 열면 레이어가 나타나요"가 뜨고, 데모(`/display/demo`)는 보기용 레이어 7개를 보여 준다.

행 하나는 이름(행 폭의 24%, 넘치면 …), 켜져 있을 때만 보이는 음소거/솔로 표시, 볼륨 막대(150%에서 가득, 손잡이 없음), 볼륨 %다. 지금 들리지 않는 레이어(음소거, 다른 레이어의 솔로에 밀림, 0%)는 시안처럼 행 전체가 흐리다. 8의 오른쪽 라벨은 패널 밑으로 지나간다. 카메라 칸은 시안처럼 가로로 넓고, 몸 전체가 보이는지 보는 칸이라 4:3 화면을 자르지 않고 칸 안에 맞춰 넣는다.

저장된 타임라인 분석("Project analysis", `analysis-summary.js`: 부위별 사용 비율, 음악 레이어와 움직임, 분석된 시간 비율)은 분석이 제대로 도는지 확인하는 정보라 패널이 아니라 디버그 창(`D`, 또는 `F12` 버튼 바의 "Debug · D")에 있다. "Open analysis inspector" 버튼 바로 위에 펼친 채로 놓이고, "View analysis details"를 누르면 분석 화면이 열린다.

| 값 | 기본 | 뜻 |
|---|---|---|
| `--panel-top` / `--panel-right` / `--panel-bottom` | `50` / `41` / `52` | 카드와 실제 화면 위·오른쪽·아래 끝 사이(16:9가 아닌 화면에서도). 접었을 때의 탭은 화면 오른쪽 끝에 붙는다 |
| `--panel-width` / `--panel-radius` / `--panel-padding` | `384` / `24` / `24` | 카드 폭 / 모서리 / 안쪽 여백 |
| `--panel-bg` | `#1b1733cc` | 패널 바탕(반투명) |
| `--panel-blur` | `6` | 패널 뒤 장면을 흐리는 정도. `0`이면 흐리지 않는다(컴퓨터가 덜 바쁘다) |
| `--panel-genie-ms` | `500` | 패널이 탭에서 흘러나오거나 들어가는 데 걸리는 시간(ms). `0`이면 움직이지 않고 바로 열리고 닫힌다 |
| `--panel-edge` | `#ffffff1a` | 카드 테두리와 탭 테두리 |
| `--panel-text` / `--panel-sub` | `#f1eeff` / `#a9a3c9` | 글자 / 곡 줄·% 값 |
| `--panel-row-border` | `#d7d1ff40` | 행 테두리 |
| `--panel-track` / `--panel-track-height` | `#ffffff24` / `10` | 볼륨 막대의 빈 부분 색 / 두께 |
| `--panel-fill` | `linear-gradient(to bottom right, #d4d2fa, #c7d5fa 45%, #f0c8f2)` | 볼륨 막대의 찬 부분(시안의 연보라 → 분홍). 손잡이는 시안처럼 없다. 시작 쪽은 둥글고 끝은 각지다. 들리지 않는 레이어는 회색 |
| `--panel-scroll-thumb` | `#ffffff8c` | 패널 목록 스크롤 막대(반투명 흰색). 위아래 버튼과 바탕은 없고, 마우스가 목록 위에 있을 때, 스크롤되는 동안과 그 뒤 0.8초, 막대를 잡고 있는 동안 보인다. 보이는 굵기는 5 프레임 px지만 잡을 수 있는 폭은 10이라 마우스로 잡아 끌기 쉽다(넓어진 몫은 카드 안쪽 여백으로 나가서 행 폭은 그대로다) |
| `--panel-chip-bg` / `--panel-chip-text` | `#705df940` / `#d7d1ff` | 음소거·솔로 표시 |
| `--panel-title-size` / `--panel-name-size` / `--panel-value-size` | `18` / `14` / `11` | 제목 / 레이어 이름 / % 값 글자 크기 |
| `--panel-row-gap` | `10` | 행 사이 간격(시안은 20, 더 촘촘하게 줄임) |
| `--panel-silent-opacity` | `.4` | 들리지 않는 레이어 행의 진하기 |
| `--panel-camera-height` / `--panel-camera-bg` | `184` / `#120f22` | 카메라 칸 높이 / 바탕 |

폰이 보낸 값이 제대로 왔는지는 디버그 창(`D`)의 세 줄로 본다. `Music state`는 마지막으로 받은 값의 번호(rev)와 받은 지 몇 초인지, `Server check`는 서버가 가진 값과 폰이 2초마다 보내는 확인 값이 같은지(`ok`, 서버가 뒤처지면 `behind`, 서버가 값을 받지 않았으면 `rejected: 이유`), `This screen`은 이 화면이 가진 값이 같은지(`ok`, 다르면 `resending`: 서버에 다시 달라고 했다)다.

## 글자 바꾸기 (`static/display/messages.js`의 `TEXT` 표)

`TEXT.en`(영어, 기본)과 `TEXT.ko`(한국어)가 같은 모양으로 있다.

| 항목 | 무엇 |
|---|---|
| `suggest` | 캐릭터의 제안. 대상별(arm_l, …, low, high, left, right) 한 문장 |
| `states` | 짧은 대답: `explored`(You tried it!), `unanswered`(Maybe later.), `accepted`, `dismissed` |
| `label` | 라벨 단어: 팔다리 이름(`names`) |
| `notices` | 안내 문구(가만히 서기, 화면 안으로, 카메라 권한 등) |
| `panel` | 오른쪽 패널: 제목, 탭, 빈 목록 문구, 음소거/솔로, `stems`(레이어 이름; 없는 이름은 폰이 보낸 그대로), `camera`(카메라 칸 상태) |
| `status`, `on`/`off`, `labels`, `debug`, `barClose`, `demo`, `moves`, `yes`/`notNow`… | 버튼 바 |

**주의: 영어 제안 문구는 서버에도 있다.** 제안 문장은 서버(`server/app/display_agent.py`의 `LocalPromptGenerator.PROMPTS` title)가 정해서 보낸다. 화면은 그 문장이 `TEXT.en.suggest`와 같을 때만 고른 언어(한국어 등)로 바꿔 보여 준다. 그래서 **영어 제안 문구를 고치면 두 곳을 똑같이 고쳐야** 한다. 다르면 한국어 모드에서도 서버의 영어 문장이 그대로 뜬다(나중에 다른 생성기, 예를 들어 AI 모델이 만든 문장도 이렇게 그대로 보이도록 한 것이다). 한국어 문구만 고칠 때는 `TEXT.ko.suggest`만 고치면 된다.

동작 설명 페이지(`/display/moves`)의 제목·설명은 `server/app/static/display/moves.js`의 `TEXT`에 따로 있다.

## 모양 바꾸기

### 8 모양

- 위치: `display.html`의 `<clipPath id="eight-shape">` 안 `<path d="…">`. 지금 path는 Figma에서 8만 따로 내보낸 SVG(2026-12-07)를 프레임 좌표로 옮긴 것이다(가로 +451.42, 세로 +102.09: 예전 8과 가운데를 맞춤).
- 바꾸는 법: Figma에서 **1280×720 프레임 그대로** 8을 SVG로 내보내고, 그 path의 `d` 값을 넣는다. 8만 따로 내보내면 좌표가 프레임 기준이 아니므로 위치를 옮겨야 한다. 가운데가 뚫린 모양이라 `clip-rule="evenodd"`는 그대로 둔다.
- 내보낸 SVG의 채우기 색은 쓰이지 않는다. path는 윤곽으로만 쓰이고, 색은 그라데이션이 칠한다. 그림자도 같은 path(`id="eight-outline"`)를 가져다 쓰는 별도 층이라 따로 고칠 필요가 없다(색이 바뀔 때마다 그림자를 다시 그리지 않으려고 나눠 두었다). 내보낸 SVG의 그림자 값(`feOffset`·`feGaussianBlur`)이 바뀌면 `#eight-shadows` 필터에 옮긴다.
- 모양이나 크기가 크게 달라지면 같이 맞출 것:
  - 그라데이션 범위: 바로 위 `eight-left`·`eight-right`의 `y1="104" y2="651"`(8의 위·아래 끝), `eight-across`의 `x1="459" x2="820"`(왼쪽·오른쪽 끝)
  - 색을 칠하는 사각형: `<rect x="440" y="90" width="400" height="580">` 두 개(8을 다 덮으면 된다)
  - 라벨 점 위치 `--label-*`, 궤도 `--orbit`

### 캐릭터 모양

- 모양은 확정 시안 `docs/superpowers/specs/2026-12-07-display-character-panel/ghost-style-v12.html`을 그대로 옮긴 것이다. 몸 윤곽(`PROFILE`, 크기 `U`·`R0`), 색(몸 그라데이션 `#DCCBFF → #BFD1FF → #FFBDF3`, 효과 색)은 `static/display/character.js` 안에 있다. 움직임의 세기는 위 `--character-*` 디자인 값으로 바꾼다.
- 예전 캐릭터 그림 `static/display/assets/character-body.svg`와 궤도 그림 `eight-orbit.svg`는 서버가 계속 제공하지만 화면은 쓰지 않는다. 원본 `outputs/character-motion/Character.animated.svg`도 보존한다.
- `--orbit-home`은 고정된 말하기 위치를 조절한다.
- 기본 화면은 **Show AI intervention** 버튼을 조건으로 제안을 바로 표시한다. 기존 자동 개입 시연은 `?intervention=auto`를 명시할 때만 화면에 표시된다.

### 말풍선 모양

- `static/display/guide.js`의 `shapeBubble()`이 말풍선 크기에 맞춰 둥근 몸통과 꼬리를 한 윤곽으로 그린다(그래서 그라데이션과 그림자가 꼬리까지 이어진다).
- 꼬리 크기·색은 디자인 값으로 바꾼다. 모서리 둥글기 등 모양 자체는 이 함수의 반지름 `r`(지금은 높이의 절반, 즉 알약 모양)을 고친다.

## 관련 파일

| 파일 | 무엇 |
|---|---|
| `server/app/display.html` | 화면 구조·8·캐릭터 SVG |
| `server/app/static/display/display.css` | 반응형 스타일과 디자인 값 |
| `server/app/static/display/messages.js` | EN/KO 문구 |
| `server/app/static/display/labels.js`, `eight-colors.js` | 부위별 라벨과 사용도 색상 |
| `server/app/static/display/guide.js`, `character.js`, `character-math.js`, `limb-shares.js` | 말풍선 표시, 캐릭터 그리기·기울기·효과, 8과 같은 부위 비율 |
| `server/app/static/display/reader.js`, `recording.js` | 웹캠/데모 추적과 녹화 |
| `server/app/static/display/main.js` | 화면·디버그·방 연결 조립 |
| `server/app/static/display/panel.js`, `music-data.js` | 오른쪽 패널, 폰이 보낸 레이어 값과 그 확인 |
| `server/app/display/music.py` | 서버가 레이어 값을 검사해 화면에 넘기고 확인 값을 비교 |
| `app/src/projection/musicLink.ts` | 폰이 레이어 값과 확인 값을 보내는 규칙 |
| `server/app/moves.html` | 동작 설명 페이지 |
| `server/app/display_agent.py` | 캐릭터가 언제 무엇을 물을지, 영어 제안 문구(`PROMPTS`) |
| `app/src/tracking/figures.ts` | 가상 댄서(데모와 동작 설명 페이지의 움직임) |
| `app/src/tracking/config.ts` | 인식 기준값(`labels`: 동작 단어, `labels.step`: 스텝, `answer`: O, `targets`). 동작 단어 기준값을 바꾸는 법과 변경 기록: [TRACKING.md](TRACKING.md#디스플레이의-동작-단어-정하는-법과-기준값-바꾸기) |

`app/src/tracking/`의 코드를 바꾸면 `app/`에서 `npm run build:display`로 `server/app/static/tracking.js`를 다시 만들어야 화면에 반영된다. `display.html`·`moves.html` 및 `static/display/`의 JS/CSS만 바꿀 때는 필요 없다.

### 디스플레이 파일 갱신과 첫 프레임

서버가 HTML과 `static/display/` 자산의 변경 시각·크기를 기반으로 버전을 생성해 `/static/display/<revision>/...` URL로 제공한다. 상대 경로 JS import도 같은 버전을 따라가므로 이전 `guide.js`와 새 CSS/HTML이 섞이지 않는다. HTML·자산은 `Cache-Control: no-cache`로 재검증한다. 캐릭터는 JS가 처음 그릴 때부터 나타난다.
