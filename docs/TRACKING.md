# 카메라 트래킹 — 몸을 어디에 썼는지 비추기

세션 화면의 **[카메라] 탭**: 폰을 세워 두고 음악에 맞춰 춤추면, 폰이 혼자 카메라 → 자세 인식(MediaPipe) → 부위·높이 집계 → "안 가본 쪽" 제안까지 처리한다. 집계 창은 곡의 실제 8카운트를 따른다.

- 설계: `docs/superpowers/specs/2026-10-14-body-tracking-design.md` · 구현 계획: `docs/superpowers/plans/2026-10-14-body-tracking.md`
- 원래 프로토타입(Python): 태양의 `id403` 레포. 옮긴 뒤에는 이 레포의 TypeScript가 원본이고, id403은 정답 데이터를 만드는 기준으로만 쓴다.

## 원칙
1. AI는 안무나 "맞는" 동작을 만들지 않는다. 쓴 부위·높이라는 사실만 비추고 안 가본 쪽을 제안한다. 점수·순위·처방 없음.
2. 습관이 아니라 안 가본 쪽을 보여준다(`underused`, 화면에서는 "안 가본 쪽"). 빨간색·경고 표현 없음.
3. 자세 인식용 영상 프레임과 관절 좌표는 MediaPipe 처리 뒤 저장하지 않는다. 사용자가 세션에서 명시적으로 영상 녹화를 시작하면 별도의 무음 영상 파일을 기기에 저장하고, 동기화 버튼으로 직접 선택한 경우에만 서버에 업로드한다. 일반 세션 기록에는 집계 숫자만 남는다.
4. 가려진 부위는 "안 쓴 것"이 아니다. 부위마다 관측된 프레임만 센다.

## 구조
| 경로 (app/) | 역할 |
|---|---|
| `modules/pose-camera/` | Kotlin Expo 모듈. CameraX 전면 카메라 미리보기 + MediaPipe Pose(lite, GPU→CPU) → `onPose` 이벤트(관절 좌표·시각만). 카메라·엔진이 시작하지 못하는 치명적 오류는 짧은 한국어 메시지와 함께 `onError`로 JS에 전달된다. 카메라는 뷰가 붙어 있고 활성일 때만 돈다. 외부 카메라는 `FrameSource` 구현을 하나 더 만들면 된다 |
| `src/tracking/` | React 없는 TypeScript 로직: 스무딩, 캘리브레이션, 부위 활동, 높이, 집계 창, 제안, 세션, 스토어. `scripts/load-ts.cjs`로 node에서 바로 테스트 |
| `src/components/tracking/` | 카메라 탭, 관절 선 오버레이, 부위 막대, 분석 탭 카드 |
| `src/tracking/config.ts` | 모든 임계값. id403 `config/default.yaml`과 공유하는 섹션은 키·값이 같아야 한다(정답 테스트가 검사). `app` 섹션은 이 앱 전용이며 `min_bpm: 30` / `max_bpm: 300`을 포함한다. `moves`, `labels`, `answer`, `targets`도 앱 전용이다 |
| `src/tracking/labels.ts` | 디스플레이용 말: 최근 4초의 부위별 동작(reach·circle(어깨 또는 팔꿈치 중심)·…, 다리는 step: 한 발로 버티는 동안 다른 발이 떨어졌다 디딤), 질감, 박자, 공간(좌·중·우, 높이, 앞뒤). 충분히 보이지 않은 부위는 "모름"(null)이다. 카메라 떨림 대책: 속도는 프레임 사이가 아니라 0.1초 폭으로 재고(`labels.speed_span`), 처음 가만히 선 동안 부위별 떨림 속도를 재서 이후 속도에서 뺀다(`labels.noise`) 웹캠 페이지의 `movement.js`를 옮긴 것 |
| `src/tracking/answer.ts` | 머리 위 O 3초 = 캐릭터의 질문에 '예'. 묻는 동안 시작한 O만 센다 |
| `src/tracking/targets.ts` | 캐릭터가 짚을 대상(팔다리·low/high·left/right)의 부족(최근 30초)과 해봄(8카운트), 8의 색에 쓰는 팔다리별 비율(`limbShares`) |
| `src/tracking/figures.ts` | 대본대로 움직이는 가상 댄서: 디스플레이 데모(카메라 대신)와 동작 설명 페이지(`/display/moves`). `readMove`는 실제 라벨러로 읽은 결과 |
| `src/tracking/display.ts` | 디스플레이 한 프레임: 웹캠 프레임 → 세션·라벨·O·히트맵 → 중계 패킷(`buildPacket`). 서버 페이지가 쓰는 묶음의 입구 |

## 명령 (app/에서)
```
npm run models          # MediaPipe lite 모델 받기 (git 제외, 첫 빌드 전에 한 번)
npm run test:tracking   # 트래킹 로직 테스트 + id403 정답 비교 + 묶음이 최신인지
npm run build:display   # src/tracking/를 server/app/static/tracking.js로 묶기 (src/tracking/를 바꾸면 반드시)
npx expo prebuild --platform android --no-install
npm run build:android   # Windows·Mac 모두
npm run android -- --check
```
- Windows: `scripts/android.cjs`가 `java.exe`를 찾아 `.\gradlew.bat`을 실행한다. `npm run android -- --check`는 환경만 점검하고, `npm run build:android`는 APK만 빌드한다.
- 모델 파일이 없으면 Gradle이 안내 메시지와 함께 실패한다. 그때 `npm run models`를 실행한다.
- EAS 클라우드 빌드에는 git 제외된 모델이 없으므로 `eas-build-post-install` 훅(`npm run models`)이 빌드 중에 내려받는다.
- 중간에 끊긴 빌드 뒤에 CMake가 "deleting depfile: Permission denied"를 내면 `app\android`에서 `.\gradlew.bat --stop` 후 다시 빌드한다.
- Xiaomi/MIUI 폰은 개발자 옵션의 **"USB를 통한 설치"**를 켜기 전까지 `adb install`이 `INSTALL_FAILED_USER_RESTRICTED`로 실패한다.

### 테스트 작성과 정답 비교
- 트래킹 테스트는 `scripts/tracking/*.test.cjs`이고, `scripts/load-ts.cjs`가 TS 모듈을 매번 새 vm realm에서 실행한다. realm이 다르면 strict `deepEqual`이 프로토타입을 비교해 실패하므로, 테스트는 `node:assert/strict` 대신 `scripts/tracking/assert.cjs`(realm에 안전한 deepEqual)를 쓴다.
- 정답 테스트(`golden.test.cjs`)는 모든 숫자를 상대 오차 1e-6으로 비교한다(설계 §5.1). 허용오차 표는 없다. `pyRound`는 Python `round()`처럼 정확한 십진 값으로 .5 동점을 정한다.
- 정답 데이터는 id403의 `golden-export` 브랜치(커밋 b51bb65), `tools/export_golden.py`에서 만든다.

정답 데이터 다시 만들기 (id403 로직을 바꾼 경우만):
```
cd <id403>
.venv\Scripts\python.exe tools\export_golden.py --out <EIGHT>\app\scripts\fixtures\tracking
```

## 화면과 동작
- 세션 화면 위 [믹서 | 카메라] 탭. 카메라는 카메라 탭이 보일 때만 켜진다. 녹화 중에는 세션의 재생 이동과 탭 전환을 잠근다. 믹서는 탭을 바꿔도 그대로 동작한다.
- [춤 시작]: 5초 카운트다운 → (처음이면) 가만히 3초 → 음악 자동 재생.
- [다시 맞추기]: `store.requestRecalibration()`을 호출한다. 트래커를 초기화하고, **다음** [춤 시작]에서 가만히 3초 측정을 다시 하게 한다. [춤 시작] 흐름 안에서는 `store.recalibrate()`가 쓰인다. 어느 쪽이든 세션 누적은 유지한다.
- 음악이 재생 중이고 트래킹 중일 때만 집계·제안한다. 제안은 글자로 8초 보인다(음성 없음).
- 8카운트 창: 서버 분석(`analysis.eights`) → 없으면 BPM 8박(`job.tempo`가 30~300일 때) → 없으면 4초 단위. `planFor`는 선택 인자로 `bpm`(`min_bpm`·`max_bpm`)을 받으며, 범위를 벗어난 템포는 4초 고정 격자로 처리한다. 반복 구간 되감기·뒤로 탐색·곡 처음으로 돌아가기에서 새 창이 시작된다.
- 화면의 "3 / 8" 박 번호는 현재 8카운트를 8등분한 위치다(`analysis.beats`를 쓰지 않는다). 실기기에서 어긋나 보이면 beats 기준으로 바꾼다.
- 세션 기록: `Session.tracking = { version: 1, trackedMs, totals, moves? }`(5초마다 저장). 이어하기 하면 누적이 이어진다. 분석 탭의 "카메라로 본 몸 사용" 카드는 30초 이상 트래킹한 세션을 합친다.

## 동작 감지와 공간 (분석 탭에서만)
세션 중에는 화면에 띄우지 않고 세어 두었다가, 분석 탭의 **Patterns → "카메라로 본 동작"**과 **Space → "카메라로 본 공간"** 카드에 보여준다. 로직은 `src/tracking/moves.ts`(`MoveDetector`, `LiveSession`이 함께 돌림), 임계값은 `config.ts`의 `moves` 섹션(모두 (tune)), 테스트는 `scripts/tracking/moves.test.cjs`.

| 구분 | 무엇을 세나 | 판단 |
|---|---|---|
| 팔 뻗기 | 좌우 × 위·옆·아래 | 팔꿈치가 펴지고 손목이 어깨에서 멀어짐. 방향은 뻗는 동안 가장 높이 간 각도. 팔 돌리기의 일부면 세지 않음 |
| 손 모으기 | 횟수 | 두 손목이 몸통 길이의 0.3배 안으로 붙음 |
| 팔 돌리기 | 좌우 | 손목이 어깨를 중심으로 2.5초 안에 거의 한 바퀴(315°) |
| 다리 | 좌우 들기(작게·크게), 좌우 움직인 양 | 한쪽 발목이 다른 발목보다 올라감(점프는 아님). 움직인 양 = 골반 기준 발목 이동 거리 |
| 회전 | 반 바퀴 단위 | 어깨 폭이 좁아짐 → 얼굴이 사라지거나 어깨 좌우가 뒤바뀜 → 다시 정면. 뒷모습을 못 알아봐도 좁아짐이 2.5초 안에 두 번이면 한 바퀴 |
| 공간 | 점프·앉기·옆 이동·기울이기 횟수, 3×3 칸별 시간 | 캘리브레이션 때 선 자리 기준. 가로 = 춤추는 사람의 왼쪽·가운데·오른쪽, 세로 = 높음·중간·낮음. 몸 크기가 30% 넘게 달라지면(폰 쪽으로 걸어감) 공간은 세지 않음 |

- 음악 재생 중 + 트래킹 중일 때만 센다. 정면이 아닐 때(옆·뒤)는 팔 동작과 기울이기를 세지 않는다.
- 저장: `Session.tracking.moves`(`MoveTotals`, 횟수와 칸별 ms만). 동작을 센 적 없는 예전 세션에는 없고, 분석 카드는 `moves`가 있는 세션만 합친다.
- 카메라 쪽으로 뻗기·차기는 깊이를 몰라 못 센다. 임계값은 합성 자세와 노트북 웹캠 한 번(2026-10-22)으로만 맞췄다. 실제 영상으로 다시 맞춘다.

## 디스플레이의 동작 단어: 정하는 법과 기준값 바꾸기
디스플레이(웹캠·폰 카메라 모두)의 라벨에 뜨는 단어(Hold, Reach, Circle, Step…)는 `src/tracking/labels.ts`가 정하고, 기준값은 `config.ts`의 `labels` 섹션에 있다. 이 섹션은 앱에만 있는 값이라 id403 정답 비교에 걸리지 않는다.

**정하는 법**
- 한 프레임이 아니라 **최근 `window_s`초(지금 4초) 동안의 프레임 전체**로 부위마다 정한다. 창은 계속 밀리며 다시 계산된다.
- 먼저 그 창의 평균 속도(처음 가만히 섰을 때 잰 떨림을 뺀 값)가 `speed.still`보다 느리면 **Hold**다. 자세와 상관없다. 움직였으면 손(발)이 지나간 길로 원(Circle) → 뻗기(Reach) → 스윙(Swing) → 흔들기(Shake) 순서로 정하고, 다리는 스텝(Step)을 먼저 본다.
- 그래서 팔을 뻗은 채 멈추면, 뻗던 동작이 창 안에 남아 있는 동안(멈춘 뒤 최대 약 `window_s`초) Reach로 남았다가 Hold로 바뀐다. Hold는 "움직이지 않음"이지 "팔을 뻗은 자세"가 아니다.

**바꾸는 법**: `app/src/tracking/config.ts`의 `labels` 값을 고친다 → `app/`에서 `npm run build:display` → 디스플레이를 새로고침(`Ctrl+F5`). 폰 앱은 다시 빌드해야 반영된다. 바꾼 뒤 `npm run test:tracking`으로 예시 동작이 여전히 제 단어로 읽히는지 확인한다(`labels.test.cjs`, `figures.test.cjs`가 실패하면 그 값에서 그 동작이 달리 읽힌다는 뜻이다). 값을 바꾸면 아래 **변경 기록**에 한 줄 남긴다.

| 값 | 지금 | 크게 하면 | 작게 하면 |
|---|---|---|---|
| `window_s` | 4 (초, 120 BPM에서 8카운트쯤) | 단어가 안정적이고 느리고 큰 동작도 잡힌다. 멈춘 뒤 Hold로 바뀌기까지 오래 걸린다 | 멈추면 빨리 Hold가 된다. 대신 단어가 자주 바뀌고, 느린 동작을 덜 잡는다(원은 창 안에서 ¾바퀴 이상 돌아야 하고, 박자는 창 안에 속도 정점이 3번 이상 있어야 판단한다) |
| `speed.still` / `slow` / `fast` | 0.12 / 0.5 / 1.3 (몸통 길이/초) | `still`: 꽤 움직여야 움직였다고 본다 | `still`: 작은 움직임도 잡지만 떨림에 민감해진다 |
| `speed_span` | 0.1 (초) | 속도를 더 긴 폭으로 재서 떨림에 강하다. 빠르고 작은 흔들기를 놓친다 | 빠른 흔들기를 잘 잡지만 떨림이 움직임처럼 보인다 |
| `noise.multiplier` | 2.0 | 떨림을 더 많이 빼서 가만히 있는 부위가 안정적이다. 작은 움직임을 놓친다 | 작은 움직임을 잡지만 가만히 있는 부위가 Shake로 읽힐 수 있다 |
| `calibrate_s` / `calibrate_move` | 1.5 (초) / 0.18 (몸통 길이) | 처음에 더 오래, 덜 엄격하게 서도 된다 | 짧고 엄격하다(떨림이 큰 카메라에서는 보정이 안 될 수 있다) |
| `limb.circle_rad` / `reach` / `swing_rad` | 1.5π / 0.3 / 0.5 | 원·뻗기·스윙으로 보는 기준이 엄격해진다 | 느슨해진다 |
| `step` | 발 들기 0.1, 옮기기 0.15, 최대 0.5, 창에 2번 | 스텝 기준이 엄격해진다 | 느슨해진다(가만히 선 발의 떨림을 스텝으로 볼 수 있다) |

**변경 기록** (값을 바꾸면 위에 추가: 날짜, 값, 이유)

| 날짜 | 값 | 이유 |
|---|---|---|
| 2026-11-24 | `speed_span` 0.1, `noise` { multiplier 2.0, max 1.0 } 추가, `calibrate_move` 0.18 | 웹캠 떨림 때문에 가만히 있는 부위가 Shake로 읽힘. 가상 댄서 + 떨림(화면 높이의 0.2~0.6%)으로 맞춤 |
| 2026-11-23 | `labels` 첫 값 (`window_s` 4 등) | 가상 댄서로 맞춘 첫 값. 실제 댄서로 다시 맞춘다 |

## 메시지 형식 (하드웨어·프로젝터로 보낼 때 그대로)
`src/tracking/types.ts`가 원본이고, 필드는 id403 `docs/message-schema.md`와 같다.

| 종류 | 빈도 | 필드 |
|---|---|---|
| `UsageMessage` (type 없음) | 10 Hz × 창 3개 | `t`, `window` (`8count` · `recent` · `session`), `segments` {head, torso, arm_l, arm_r, leg_l, leg_r}, `level` {low, mid, high}, `current_level`, `underused`, `tracking_ok` |
| `status` | 10 Hz | `t`, `state` (waiting · calibrating · tracking), `progress`, `session_s` |
| `feedback` | 드물게 | `t`, `kind` (segment_unexplored · level_unexplored · explored), `target`, `text` |
| `pose` | 사람이 잡힌 프레임마다 | `t`, `aspect`, `lm` (33 × [x, y, visibility], 거울 반전 안 함) |
| `perf` | 1 Hz | `t`, `source_fps`, `pose_fps`, `detect_rate`, `lat_ms` {capture_pose, pipeline} {p50, p95}, `capture_from`, `model`, `delegate`, `errors` |

- `window: "8count"`은 이 앱에서 "곡의 현재 8카운트"다(id403에서는 최근 4초).
- 왼쪽·오른쪽 = 춤추는 사람 본인의 왼쪽·오른쪽.

## 실기기 체크리스트 (갤럭시)
아직 실기기에서 돌려 보지 않았다. 폰으로 확인한 뒤 결과 칸을 채운다.

| 항목 | 결과 | 날짜·기종 | 메모 |
|---|---|---|---|
| 카메라 권한 허용 / 거부 / 설정에서 다시 허용 | 미확인 | | |
| 미리보기와 관절 선이 겹침 (손 들기·기울기로 좌우 확인) | 미확인 | | |
| [춤 시작]: 카운트다운 → 가만히 3초 → 자동 재생 | 미확인 | | |
| 사람이 안 잡히면 "카메라 앞에 서 주세요"로 기다림 | 미확인 | | |
| 카운트다운 중 dock으로 재생 → 자동 재생을 또 하지 않음 | 미확인 | | |
| 탭 전환 시 카메라 꺼짐·켜짐, 백그라운드 갔다 오기 | 미확인 | | |
| 반복 구간·탐색 시 8카운트 창이 새로 시작 | 미확인 | | |
| 일시정지 → "일시정지 · 집계 멈춤", 다시 재생하면 이어짐 | 미확인 | | |
| 저장하고 나가기 → 이어하기 → 누적 이어짐 | 미확인 | | |
| 세션 마치기 → 분석 탭 카드 | 미확인 | | |

## 측정 (lite)
| 기종 | delegate | pose_fps | capture_pose p50 / p95 (ms) | detect_rate | id403 A1 (같은 기종) |
|---|---|---|---|---|---|
| | | | | | |


## Webcam movement history (prototype)

The webcam packet may include `movementHistory` while tracking. It is computed from the existing overlapping movement labels and is scoped to the open webcam page; it is not persisted across sessions. `balance` compares arms plus torso against both legs (head excluded), reports the current >60% bias duration and previous 30–120 second average. The torso is deliberately assigned to upper for this definition, not a physical division of the torso.

`motion` contains the existing normalized whole-body speed, extent, displacement, a finite-difference speed-change estimate and recent distributions. Its acceleration is a derivative of window-averaged speed, not joint acceleration; values and thresholds need calibration. `events` are debounced (0.8 s) per-part labels and their observed durations, `transitions` list adjacent labels per part, and `sequences` contain repeated label-pair and size-variation candidates. These are coarse heuristic observations from overlapping four-second windows; they do not establish identical choreography, true novel movements, physical flow or a long-term personal baseline. A tracking gap interrupts event continuity.

The camera sends these bounded summaries to the relay, which validates and forwards them to viewers; pose landmarks and video are not included. This path does not yet save observations to the project or feed the agent. Music time alignment, long-term baseline, actual movement sequence recognition, threshold tuning and real-camera validation remain to be done.


## Webcam four-count trajectory repetition prototype

The phone sends current music position, playback rate, loop range and nearby four-count boundaries from the song's analysed beat grid (count 1→5 and 5→1). The relay sends these to the webcam. The webcam extrapolates the latest position using the playback rate, waits for a fresh clock and a complete analysed four-count, and compares each arm/leg in that music interval. Missing beat data, lost tracking, paused music, seeks and loop discontinuities discard incomplete segments. The standalone webcam supports a manually entered debug BPM; this is a synthetic grid, not the song's detected beat grid. Raw camera motion time and music interval endpoints are both included in match metadata; they are not a synchronized global clock. Network latency is not calibrated.

`repetition.ts` compares shoulder/elbow/wrist relative to the shoulder using shoulder width, and hip/knee/ankle relative to the hip using hip width. Each side needs its own joints and both category anchors; the other half of the body is not required. Unstable/narrow projected widths are excluded. Windows need ≥85% valid frames, sufficient motion and no visibility gap over 0.25 seconds; bounded short gaps are interpolated, not assumed stationary. Resampled and amplitude-normalized displacement paths use bounded DTW with an initial-posture penalty. A heuristic 0.5 score is a candidate threshold, not a validated probability; changing normalization affects scores and needs fresh real-camera calibration. Paths remain in memory, bounded summaries are relayed and fed into manual intervention; results are not persisted. Beat-aligned windows are not semantic movement segmentation. Network latency is not calibrated. A repeat whose loop wraps exactly at a four-count boundary can be dropped; repeated four-count-only loops need explicit wrap events.
