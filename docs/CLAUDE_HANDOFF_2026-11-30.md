# 작업 인계: 촬영, 타임라인 동작 비교, AI 개입, 편집기

작성일: 2026-11-30 (Codex → Claude 이어서 작업, 같은 날 갱신). 구현 완료 여부와 실기기 미확인 사항을 구분한다.

## 주의: 작업 트리

- 앱, 서버, 디스플레이, 워치 관련 기존 작업이 다수 **커밋되지 않은 상태**다. `git status --short`로 확인하고 사용자 변경을 보존한다.
- `app/AGENTS.md`를 먼저 읽는다. 앱은 Expo SDK 57이며 앱 작업 후 typecheck와 lint를 실행한다.
- 아래 기능은 **폰·웹캠 실기기에서 아직 확인하지 않았다.** 단위 테스트·타입·린트 통과가 연속 촬영, 제스처 감도, 미리보기 탐색 성능을 검증한 것은 아니다.

## 사용자가 원하는 최종 흐름

1. 폰은 개발·테스트용, 워치는 향후 주 조작 기기다. 웹캠으로 촬영하고 폰에서 음악을 재생한다.
2. 촬영은 **무음 영상 그대로** 저장하고 음악은 별도 오디오 레이어로 둔다(영상과 노래를 합치지 않는다). 저장된 촬영은 원곡 시간축의 해당 위치에 choreography 타임라인으로 자동 배치한다. 겹치는 부분은 **가장 나중에 촬영한** 영상이 갖고, 기존 클립의 앞뒤 나머지는 보존한다.
3. 프로젝트의 동작 기준은 현재 choreography 타임라인에 실제로 남아 있는 영상 구간이다. 트림·이동·교체·삭제가 기준에 반영된다.
4. 원곡 beat grid로 4카운트씩 나눠 팔과 다리를 따로 비교한다. 다른 영상의 충분히 떨어진 4카운트와 유사도 50% 이상인 반복을 찾는다. 50%는 테스트 중인 휴리스틱 임계값이며 정확도나 확률이 아니다. 관측되지 않은 부위는 0점이 아니라 판단 보류다.
5. 촬영·음악 재생과 영상 전송·변환·저장·특징 비교가 병행된다. 처리 중에도 곧바로 재촬영할 수 있고 음악 재생이 끊기지 않는다.
6. AI는 아직 자동 개입하지 않는다. Inspector에서 후보와 이유를 검증한다. 추천 문구는 텍스트만.
7. 편집기는 CapCut과 같은 **편집 기능만** 가진다: 타임라인 좌우 드래그로 프레임 단위 이동(미리보기 실시간 반영), 클립 선택 후 양쪽 핸들로 길이 조절, 핀치로 확대/축소, 길게 눌러 순서 변경, 저장된 영상을 그리드에서 골라 추가.

## 개입 조건과 후보 추천 방향

- 같은 음악 구간을 3회 이상 촬영.
- 다른 영상의 떨어진 4카운트와 유사한 팔 또는 다리 동작이 3회 이상(유사도 50% 이상). 같은 음악 4카운트를 찍은 테이크끼리의 비교는 제외.
- 마지막 촬영 후 30초 경과(테스트용, 운영 기준은 5~10분 검토).
- 장시간 촬영과 움직임 없음(카메라 연결·추적 실패를 정지로 오인하지 않는다).

최종 제안은 현재 프로젝트에서 덜 쓴 부위·동작·레이어를 우선하고 전체 성향과 이전 수락·거절을 참고한다. 추천 생성·개인화·자동 캐릭터 표시는 아직 구현 목표가 아니다.

## 구현된 것

### 연속 촬영 (take ID 기반, 2026-11-30 완료)

- 서버 `server/app/display/recordings.py`: 방마다 take 레지스트리(`state['takes']`, 최대 8개, 상태 recording → stopped → uploading → ready | failed). 카메라는 한 번에 한 take만 녹화하고, 멈추면 바로 다음 take를 시작할 수 있다. 변환(ffmpeg, 무음 MP4, `-g 30`으로 탐색용 키프레임)은 서버 전체에서 동시 2개로 제한. 변환 후 타임라인 썸네일 시트(`server/app/filmstrip.py`)를 함께 만든다. 폰이 `record_release {take}`를 보내면 그 take 파일만 지운다. 폰 연결이 끊기면 그 방의 take 전부 삭제. 15분 넘게 내려받지 않은 ready take는 자리가 필요할 때 정리.
- 디스플레이 `server/app/static/display/recording.js`: take마다 recorder·chunks를 따로 두고, 정지 즉시 카메라를 놓은 뒤 업로드는 백그라운드에서 take ID로 진행한다.
- 앱 `app/src/features/session/useSessionRecording.ts`: 검토 단계 없이 **자동 저장** 큐. take 목록(녹화/전송/저장/완료/실패)을 `features/session/TakeList.tsx`로 보여 주고, 실패한 저장은 Retry(서버 사본으로 다시 다운로드), 저장된 take는 Remove(타임라인에서 빼고 대체됐던 구간을 복원), 진행 중 take는 Cancel. 저장은 한 번에 하나씩 순서대로. 전송 3분 초과 시 실패 처리.
- `ProjectionCard.tsx`: 카메라 단계만 추적(idle/starting/recording/stopping), 모든 이벤트에 take ID, `ProjectionLink.release(take)`. 연결이 끊기면 `disconnected` 이벤트로 미완료 take를 모두 실패 처리.
- `PlayerScreen.tsx`: take별 분석 스냅샷(`takeData` Map), 녹화 중인 take만 샘플을 모은다. 해당 take 영상이 저장돼야 세션 집계·tracking(`LiveTrackingStore.finishTake(true, id)`)에 반영된다. 저장 중인 take가 있으면 세션 종료 버튼을 잠근다(나가면 서버가 사본을 지우므로).
- `SessionScreen.tsx`: 서버 MP4와 썸네일을 그대로 내려받아 motif(`recordedAt`, `videoOffset`, `videoRate`, `strip`, `recordingAnalysis.motionWindows`)로 저장하고 `placeRecordedTake`로 배치한다(저장 완료 순서와 무관하게 최근 촬영 우선). 이전 버그(`sessionId`에 영상 id 저장)도 고쳤다. `renderRecordedTake`(음악 합성)는 더 이상 쓰지 않는다. `app/src/editor/renderTake.ts`와 서버 `choreography/render-take`는 남아 있으나 앱에서 호출하지 않는다(삭제 권한을 받지 않아 파일은 그대로 둠).

### 타임라인 기준 동작 비교 (완료, Inspector 진단 전용)

- `app/src/analysis/timelineMotion.ts`: 현재 타임라인 클립의 source 범위에 완전히 포함되는 4카운트만 기준(`timelineMotionWindows`). 가장 최근 `recordedAt` 영상의 4카운트를 다른 영상의 4카운트와 비교: 같은 부위 그룹(팔/다리, 좌우 반전 허용), 타임라인에서 8카운트 이상 떨어지고 원곡 구간이 겹치지 않을 것, 점수 ≥ 0.5. 발생 횟수 = 현재 4카운트 1회 + 매칭된 서로 다른 기준 4카운트 수, 3 이상이면 candidate. 비교는 제너레이터로 8ms씩 나눠 실행하고, 타임라인 revision이 바뀌면 이전 결과를 버린다.
- 사용자에게 아직 확정받지 않은 해석: "3회" = 현재 포함 총 3회, "충분히 멀리" = 8카운트 이상 + 원곡 구간 비중첩. `TIMELINE_REPETITION`에서 바꿀 수 있다.
- 폰이 결과를 별도 `timeline_repetition` 메시지로(revision이 바뀔 때만, 재연결 시 재전송) 서버에 보내고, `server/app/display/eligibility.py`가 검증·보관해 `distantRepetition`으로 Inspector(`Repeated movement on the timeline · diagnostic only`)에 표시한다. 개입을 자동 실행하지 않는다.

### 개입 후보 말풍선 (디버그 전용)

- `server/app/static/display/candidate-bubble.js`: 서버 `interventionEligibility.candidate`가 참이면 디스플레이 캐릭터가 말풍선으로 충족된 조건을 말한다(예: `[디버그] 개입 후보 · 같은 구간 3회 · 마지막 촬영 후 31초`). 제안을 만들거나 서버로 보내지 않는다. "닫기"(또는 N 키)로 닫으면 조건 조합이 바뀔 때까지 숨긴다. 수동 개입 제안이 있거나 Suggestions off면 그쪽이 우선이다. Debug(D) 패널의 체크박스로 끈다(브라우저별 기억).
- 조건들은 현재 OR로 묶여 있어 촬영 후 30초만 지나도 후보가 된다. 결합 방식은 사용자 확인이 필요하다.
- 말풍선이 떠 있는 동안 새 조건이 충족되면 캐릭터가 한 바퀴 돌아와 새 조건을 앞에 두고 다시 말한다.
- "마지막 촬영 후 경과 시간"은 폰이 보낸 시계(`context.clock`)로 계산한다. 촬영 시각도 폰 시계라서, 폰과 서버 컴퓨터의 시계가 어긋나도(폰이 몇 초 빠르면 30초가 지나도 조건이 안 잡히던 문제) 영향받지 않는다.
- 촬영 시도 집계(`app/src/analysis/takeAttempts.ts`)는 연속 촬영에서도 섞이지 않도록 practice event의 take ID로 짝을 맞춘다.

### 편집기 (CapCut 스타일, 편집 기능만)

- `app/src/screens/ChoreographyEditorScreen.tsx` + `app/src/features/editor/`. 어두운 전체 화면(탭바 숨김). 위: 미리보기(`EditorPreview`, 현재 클립과 앞뒤 클립의 expo-video 플레이어를 미리 띄워 컷 전환·역방향 탐색을 즉시 처리, 정지 시 정확한 탐색). 가운데: 시간 표시·재생·실행 취소/다시 실행. 아래: `TimelineEditor`(가운데 고정 재생헤드, 눈금자, 썸네일 비디오 트랙, 음악 파형 오디오 트랙).
- 제스처(PanResponder, react-native-gesture-handler 미사용): 드래그 = 탐색(관성 포함, 음악 일시정지, 미리보기 실시간), 핀치 = 확대/축소(곡 전체 ~ 약 10px/프레임), 탭 = 클립 선택/해제, 선택 클립의 흰 핸들 드래그 = 앞/뒤 트림(미리보기가 잘리는 프레임을 보여 줌, 앞쪽 트림은 원곡 정렬 유지), 길게 누르기 = 정사각 썸네일 줄로 바뀌어 순서 변경(가장자리 자동 스크롤). 접근성: 타임라인 adjustable 동작으로 1프레임씩 이동.
- 하단 도구: 선택 없음 = Add / Split / Fit / Zoom in, 선택 시 = Split / Delete / Layers(집중 레이어) / Go to. + 버튼과 Add는 `VideoPicker`(3열 그리드, 썸네일·길이·선택 순서 번호·"Add (n)", 휴대폰에서 Import). 추가는 재생헤드(또는 그 뒤 첫 빈 시간)에 놓고 빈 공간에 맞게 줄이며 기존 클립은 움직이지 않는다(`insertClip`).
- 썸네일: 서버가 만든 JPEG 시트(10열, 최대 70칸, 0.25초 단위 간격, 가운데 잘라 채움). 녹화 take는 변환 때, 가져온 영상은 `POST /choreography/filmstrip`(가져올 때·편집기를 열 때 없는 것만). 시트가 없으면 이름만 표시.
- 내보내기: 헤더 Export → 이름 입력 → 기존 `renderChoreography`(서버 `choreography/render`, 음악 레이어를 소리로 합친 MP4).
- 순수 함수: `editor/timeline.ts`(`placeRecordedTake`, `fillFreeSpace`, `clipsWithin`, `insertClip`, `trimClipStart/End`, `splitClip`, `reorderClips`, `videoTimeAt`), `editor/timelineView.ts`(줌 범위, 좌표, 눈금, 썸네일 칸, 순서 변경 슬롯, 히트 테스트).

### 그대로인 것

- 디스플레이 동작 사용량(`recordedUsage.ts`), 개입 타이밍 Inspector(`takeAttempts.ts`, `eligibility.py`)는 이전 설명과 같다.
- `server/app/static/tracking.js`는 생성 파일이다. `app/src/tracking/`을 고치면 `cd app && node scripts/build-display.cjs`.

## 실기기에서 확인할 것

1. 녹화 → 정지 직후 재녹화 반복(3~5회 연속), 음악 끊김 여부, take 목록 상태 변화, 저장 순서가 바뀌어도 최근 촬영이 타임라인을 차지하는지.
2. 배속(0.75×)·A–B 반복 촬영의 타임라인 위치와 편집기 미리보기 싱크(`videoOffset`, `videoRate`).
3. 편집기 제스처 감도: 탐색 관성, 핀치 확대 범위, 핸들 터치 영역(±22px), 길게 누르기 420ms, iOS 뒤로 가기 스와이프와 충돌 여부.
4. 미리보기 탐색 성능(Android `scrubbingModeOptions`, iOS 정확 탐색), 여러 VideoView(`surfaceType="textureView"`) 겹침.
5. 긴 녹화의 `motionWindows`(최대 160개) 카메라 메시지 크기와 `timeline_repetition` 결과의 Inspector 표시.

## 최근 실행한 검증 (2026-11-30)

```sh
cd app
npx tsc --noEmit              # 통과
npx eslint src                # 오류 0, 기존 경고 1 (ProjectionCard armTimeout deps)
node scripts/build-display.cjs
node scripts/test-*.cjs       # 17개 전부 통과 (timeline-editor, timeline-motion, tracking, library, take-attempts, recorded-usage 포함)
```

```sh
cd server
python -m unittest tests.test_webcam_recordings tests.test_projection tests.test_intervention_eligibility \
  tests.test_filmstrip tests.test_manual_intervention tests.test_display_diagnostics tests.test_movement_history \
  tests.test_repetition_evidence tests.test_recording_mix   # 42개 통과
```

`tests.test_analysis`, `test_music_*`, `test_lalal`, `test_server_e2e`는 이 검증 환경에 torch 등 ML 라이브러리가 없어 실행하지 못했다(이번 변경과 무관한 모듈).

## 다음 작업 순서

1. 위 실기기 확인 항목을 점검하고 제스처 상수(`TimelineEditor.tsx` 상단)와 반복 판정 해석(`TIMELINE_REPETITION`)을 사용자와 확정한다.
2. Inspector에서 `distantRepetition` 결과를 실제 촬영으로 검증한 뒤, 개입 후보 판단(`evaluate`)과 추천 생성을 연결한다. 자동 캐릭터 표시는 그 다음.
3. 사용하지 않는 `app/src/editor/renderTake.ts`와 서버 `render-take` 정리 여부를 결정한다.
