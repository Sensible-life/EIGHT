# Server and display source map

`./run.sh` 및 `uvicorn app.main:app` 진입점과 기존 HTTP/WebSocket URL은 유지한다.

| 위치 | 책임 |
| --- | --- |
| `app/main.py` | FastAPI 앱, CORS, 라우터, 공개 음원 디렉터리 조립 |
| `app/config.py` | 공통 경로. `DATA_DIR`, `SERVICE_DB` 환경 변수 사용 방식 유지 |
| `app/jobs/routes.py` | 음악 업로드·작업 상태·분석 결과 API |
| `app/jobs/store.py` | 작업 메타데이터 JSON 저장·복구와 잠금 |
| `app/jobs/worker.py` | 단일 워커의 디코딩 → 음원 분리 → 분석 → 인코딩 |
| `app/music_descriptors.py` | 최초 곡 분석에서 전체·구간·레이어별 음색·화성 특징 생성 |
| `app/music_mood.py` | 로컬 CLAP 모델로 곡 전체·기존 section별 분위기 추정, 모델 캐시·재사용 |
| `app/analysis.py`, `separation.py`, `lalal.py`, `audio_io.py` | 세부 음악 분석과 분리 구현. 이번 변경은 형식 정리이며 계산 로직 보존 |
| `app/service/` | 계정·인증·스냅샷·영상·커뮤니티·미션·관리자 API와 SQLite 저장 |
| `app/projection.py` | 디스플레이 라우터 조립. 방 상태를 진단용으로 내보냄 |
| `app/display/state.py` | 방·연결·임시 녹화 경로 |
| `app/display/protocol.py` | 전달 가능한 관절·동작·공간·사용도 데이터 검증 |
| `app/display/observations.py` | 웹캠 관찰과 폰 음악 맥락 결합, MovementGuide 입력 생성 |
| `app/display/diagnostics.py` | 디버그 구독·믹서 통계 검증·별도 진단 패킷 전달 |
| `app/display/relay.py` | publish/view/camera 연결 수명, 응답·브로드캐스트 |
| `app/display/recordings.py` | take ID별 녹화 명령 중계, raw 영상 업로드, FFmpeg 무음 MP4 변환(동시 2개)·썸네일·다운로드·release |
| `app/filmstrip.py` | 편집기 타임라인용 썸네일 JPEG 시트(10열, 최대 70칸) |
| `app/display/pages.py` | HTML·정적 디스플레이 파일·이전 주소 리다이렉트 |
| `app/display_agent.py` | 개입 판단, 제안 생성 경계, 선택·시도 여부 추적 |
| `app/choreography.py` | 타임라인을 하나의 MP4로 합성, 가져온 영상의 썸네일(`/choreography/filmstrip`) |

## 웹 화면

HTML은 기존 위치를 유지한다. 런타임 JS와 CSS는 `app/static/display/`에 있다. 별도 프론트엔드 빌드가 필요하지 않으며 ES modules로 직접 제공한다.

- `main.js`: 방 연결·화면 상태·컨트롤 조립
- `session.js`: viewer / webcam / phone session / demo 주소 해석
- `reader.js`: MediaPipe 로딩·프레임 처리·데모·디버그 관절 표시
- `recording.js`: take별 MediaRecorder·녹화 표시, 정지 즉시 카메라 해제 후 백그라운드 업로드
- `labels.js`, `eight-colors.js`: 분석 라벨과 8자 사용도 색상
- `guide.js`: 캐릭터 궤도와 말풍선
- `debug.js`, `dom.js`: 디버그 패널과 DOM 표시 도구
- `inspector.js`, `inspection-data.js`: 카운트·반복 동작·음악 분위기·레이어 사용도·JSON 검사 화면
- `messages.js`: EN/KO 텍스트
- `display.css`: 디자인 값과 반응형 스타일
- `moves.js/css`, `projection.js/css`: 동작 설명·공간 히트맵 화면

`app/static/tracking.js`는 계속 `../app/src/tracking/display.ts`에서 생성하는 공용 분석 번들이다. 직접 수정하지 않는다. 분석 코드를 수정하면 모바일 `app/` 디렉터리에서 `npm run build:display`를 실행한다.

현재 화면에서 소비하지 않는 세부 분석, 선택적 데이터 필드와 실험용 분석 도구도 보존한다. 새 분석 항목을 연결할 때 `tracking`의 생성 → `display/protocol.py`의 검증 → `display/observations.py`의 에이전트 입력 → 화면 모듈의 표시 경로를 확인한다.

## 확인

서버 디렉터리에서 개발 의존성을 준비한 후 다음 회귀 테스트를 실행한다. LALAL 테스트는 외부 API를 모킹하므로 결제 크레딧을 사용하지 않는다.

```bash
.venv/bin/python -m unittest tests.test_projection tests.test_display_agent tests.test_webcam_guide tests.test_service tests.test_lalal tests.test_choreography tests.test_webcam_recordings -q
```

테스트를 실제 저장소와 격리하려면 `DATA_DIR`과 `SERVICE_DB`를 임시 디렉터리로 지정한다. SQLite는 공개 `DATA_DIR` 밖에 둔다. 이번 파일 분리를 반영하려면 기존 서버를 재시작하고 디스플레이를 새로고침한다.

구성 참고: [FastAPI APIRouter](https://fastapi.tiangolo.com/tutorial/bigger-applications/), [browser ES modules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules).

## Button-triggered intervention prototype

`display/interventions.py` owns the manual proposal lifecycle and the injectable proposal generator. `static/display/intervention.js` owns the button, response and reason UI state independently of tracking freshness. The default display uses the button as its condition; append `?intervention=auto` to inspect the preserved automatic guide. The prototype uses `LocalPromptGenerator` and does not make paid/model API calls.

`/static/display/character.svg` preserves access to the canonical `outputs/character-motion/Character.animated.svg`. The live display uses `static/display/assets/character-body.svg`, a body-only derivative that keeps blinking and deformation. `eight-orbit.svg` is the downloaded Figma ellipse belonging to the 8. `orbit.js` shares its geometry with the character motion, while `guide.js` keeps the reading position fixed. Include the assets and `outputs/` when distributing this server. Run `python -m unittest tests.test_manual_intervention` in addition to the existing regression suite.

Display pages namespace all UI assets under `/static/display/<revision>/`, including relative module imports. `pages.py` fingerprints the display HTML and asset metadata on each page request and sends revalidation headers; legacy asset URLs remain available. This prevents stale guide modules from combining with a new layout during local iteration. The orbit SVG includes its initial transform before JavaScript starts.
