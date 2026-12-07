# 디스플레이 v12 캐릭터 + 오른쪽 음악 레이어 패널 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 실제 디스플레이(`/display…`)에 다음을 넣는다.
- v12 캐릭터
- 폰 믹서를 따라 하는 오른쪽 음악 레이어 패널(카메라 칸 포함)
- 폰 → 서버 → 디스플레이 음악 연결과 확인 패킷

**Architecture:**
- 폰은 이미 연 방 소켓으로 `music`(바뀔 때)과 `music_check`(2초마다)를 보낸다.
- 서버는 새 모듈 `display/music.py`에서 값을 확인·기억·전달하고, 어긋나면 `music_resend`로 다시 받는다.
- 디스플레이는 DOM이 없는 순수 모듈(`music-data.js`, `skeleton.js`, `limb-shares.js`, `character-math.js`)과 DOM 모듈(`panel.js`, `character.js`)로 나눈다. 순수 모듈은 node로 테스트한다.

**Tech Stack:**
- 서버: FastAPI WebSocket, Python unittest
- 디스플레이: 바닐라 ES 모듈, Canvas 2D
- 폰: Expo React Native(TypeScript)
- 테스트: node 스크립트(`app/scripts/*.cjs`, `load-ts.cjs`)

**Spec:** `docs/superpowers/specs/2026-12-07-display-character-panel-design.md`
시안: `docs/superpowers/specs/2026-12-07-display-character-panel/ghost-style-v12.html`

## Global Constraints
- **커밋하지 않는다.** 사용자가 요청할 때만 커밋한다(사용자 규칙). 각 태스크는 "테스트 통과"로 끝난다.
- **브랜치:** `display-character-panel`, `main`(`2011db8`)에서 딴다. 성원이 `main`에 바로 커밋하므로 끝나기 전에 `git fetch && git merge origin/main`을 하고, 겹치면 성원의 기능을 살린다.
- **성원의 진단 경로는 고치지 않는다:** `server/app/display/diagnostics.py`, `getDebug`, 분석 검사 창(`inspector.js`).
- **좌표:** 1280×720 프레임 px. 화면 px = 프레임 px × `var(--px)`. 새 디자인 값은 `display.css` 맨 위 `Design values` 블록에 두고, `docs/DISPLAY_DESIGN.md`에 적는다.
- **글자:** 새 글자는 모두 `messages.js`의 `TEXT.en`과 `TEXT.ko`에 같은 모양으로 넣는다. 디버그 창 글자만 영어.
- **순수 모듈:** 디스플레이 순수 모듈에는 `import` 줄이 없다. node 테스트가 `test-inspection.cjs`처럼 data URL로 불러오기 때문이다.
- **개인정보:** 음악 메시지에는 영상도 관절 좌표도 넣지 않는다. 화면의 개인정보 문구는 그대로 둔다.
- **메시지 크기:** 서버의 메시지 한도(카메라가 아닌 연결 16384자)는 바꾸지 않는다.
- **메시지 모양:**
  - `music`: `{type:'music', rev, song, title, playing, position, duration, master, layers:[{stem, volume, muted, solo}]}`. 곡이 없으면 `{type:'music', rev, song:null}`.
  - `music_check`: `{type:'music_check', rev, song, digest}`. 서버가 화면에 전할 때 `server` 필드를 붙인다: `'ok'` | `'behind'` | `'rejected: <이유>'`.
  - `music_resend`: `{type:'music_resend'}`.
- **digest 문자열:**
  - 머리: `[song ?? '', title, String(master)].join('\x1f')`
  - 레이어마다 `'\x1e' + [stem, String(volume), muted?'1':'0', solo?'1':'0'].join('\x1f')`를 순서대로 뒤에 붙인다.
  - 해시: UTF-8 바이트의 FNV-1a 32비트(offset `0x811c9dc5`, prime `0x01000193`), 소문자 8자리 hex.
  - `song:null`이면 `('', '', 0, [])`의 digest다.
- **digest 예시 값.** 세 곳(Python, 폰 TS, 디스플레이 JS) 테스트가 모두 확인한다.
  - A: `song 'job_42'`, `title 'Midnight Run'`, `master 80`, 레이어 `vocals 100 ✗✗`, `drums 120 ✗ solo`, `bass 90 muted ✗` → `66b8f484`
  - B: `'job_42'`, `'한밤의 달리기'`, `80`, `[vocals 100 ✗✗]` → `993c66fe`
  - C: `song null` → `d5a502e9`

## Review Focus
1. **폰 연결이 새 연결로 바뀔 때.** 앱 재시작 등으로 같은 방에 새 publish 연결이 오면, 디스플레이는 먼저 `song:null`을 받아 이전 곡의 레이어를 지우고, 새 상태를 받아 다시 채운다. → Task 1 `test_publisher_replaced_clears_music`
2. **처음 보는 레이어 이름.** 가져온 레이어나 한국어·긴 이름은 서버가 받고, 화면은 받은 이름 그대로 한 줄로 줄여 보여 준다. → Task 1 `test_parse_music`(한국어 stem 통과, 제어 문자 거부), Task 4 `stemName` 폴백
3. **솔로·음소거 조합.** 여러 레이어 솔로, 모든 레이어 음소거, 솔로 + 음소거 같은 레이어에서도 "들리는지"가 폰 `layerGain`과 같다. → Task 4 `layerRows` 테스트
4. **곡이 아직 로드되지 않았을 때.** `duration 0`, `position 0`, `playing false`여도 곡 줄이 깨지지 않는다. → Task 4 `songLine` 테스트
5. **창 크기·전체 화면·배율 변경.** 캔버스와 패널이 새 크기에 맞게 다시 그려진다. → Task 7 Step 7 확인 항목(창 크기 바꾸기)

---

### Task 0: 브랜치와 성능 기준선

**Files:**
- Create: `app/scripts/display-perf.cjs`

**Interfaces:**
- Produces: `node scripts/display-perf.cjs <url> [seconds=20]` → 한 줄 `main-thread busy: 9.4% over 20 s` 출력

- [ ] **Step 1:** `git switch -c display-character-panel` (`main` = `2011db8`인지 `git log -1 --format=%h main`으로 확인)
- [ ] **Step 2: `display-perf.cjs` 작성.** 의존성 없이 Node 22의 전역 `fetch`·`WebSocket`만 쓴다.
  - Edge 경로: `process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'`
  - 실행 인자: `--headless=new --remote-debugging-port=9333 --window-size=1280,720 --user-data-dir=<임시 폴더> <url>`
  - 진행 순서
    1. `http://127.0.0.1:9333/json`에서 page 타깃의 `webSocketDebuggerUrl`에 연결한다.
    2. `Performance.enable`을 보내고 10초 기다린다(준비 시간).
    3. `Performance.getMetrics`의 `TaskDuration`을 t0와 t0+N초에 읽는다.
    4. busy % = ΔTaskDuration / N × 100을 출력한다.
    5. Edge를 끈다.
- [ ] **Step 3: 서버 띄우기.** `cd server` 후 실행한다(백그라운드):
  ```
  python -c "import uvicorn; from fastapi import FastAPI; from app.projection import router; a=FastAPI(); a.include_router(router); uvicorn.run(a, host='127.0.0.1', port=8000)"
  ```
- [ ] **Step 4: 기준선 재기.** `cd app && node scripts/display-perf.cjs http://127.0.0.1:8000/display/demo`
  - 숫자를 이 계획 맨 아래 "측정 기록"에 적는다(디버그 창을 닫은 기본 화면).
  - 기대: 수 % ~ 15% 사이의 숫자 한 줄.

---

### Task 1: 서버 음악 채널

**Files:**
- Create: `server/app/display/music.py`
- Modify: `server/app/display/relay.py`
  - 메시지 처리 줄 `if await handle_debug_message(...)` 바로 뒤
  - `view` 입장 처리 끝
  - publish 교체(`stale`) 처리
  - `finally`의 `if current_publisher:` 브로드캐스트
- Test: `server/tests/test_display_music.py`

**Interfaces:**
- Produces (`app.display.music`):
  - `music_digest(state: dict | None) -> str`
  - `parse_music(value: dict) -> tuple[dict | None, str | None]`: 확인된 메시지(새 dict, 알려진 키만) 또는 `(None, 이유)`. 이유: `'rev'|'song'|'title'|'playing'|'position'|'duration'|'master'|'layers'`
  - `parse_music_check(value: dict) -> dict | None`
  - `async def handle_music_message(ws, state: dict, role: str, data: dict) -> bool`: `type`이 `music`, `music_check`, `music_resend`이면 처리하고 True
  - `async def send_music(ws, state: dict) -> None`: 기억한 `music`이 있으면 그 화면에만 보낸다
  - `async def clear_music(state: dict) -> None`: 기억을 지우고 모든 viewer에 `{"type":"music","rev":0,"song":null}`

**확인 규칙**
- `rev`: 0 ≤ int ≤ 2**31. bool은 int가 아니다.
- `song`: `[A-Za-z0-9_-]{1,80}` 또는 None. None이면 다른 키는 무시하고 `{type, rev, song: None}`으로 둔다.
- `title`: str, 100자 이하.
- `playing`: bool.
- `position`, `duration`: 0~86400인 유한한 수.
- `master`: int 0~100.
- `layers`: list, 16개 이하. 항목마다 다음을 모두 만족해야 한다.
  - `stem`: str, 1~64자, `str.isprintable()`, 겹치지 않음
  - `volume`: int 0~150
  - `muted`, `solo`: `type(...) is bool`

**방 상태 키**
- `music`: 확인된 dict
- `music_json`: 전달할 문자열
- `music_rejected`: 마지막 거부 이유. 받아들이면 None
- `music_resend_at`: 마지막 다시 보내기 요청 시각(`time.monotonic()`)

**`music_check`**
- 서버 상태 판정
  - `'ok'`: 기억한 `rev`·digest가 같다
  - `'rejected: <이유>'`: 다르고 `music_rejected`가 있다
  - `'behind'`: 다르고 거부 기록은 없다
- 같지 않으면 2초에 한 번까지 publisher에 `music_resend`를 보낸다.
- viewer에는 `{type, rev, song, digest, server}`를 보낸다.

**로그:** 거부할 때 `logging.getLogger(__name__).warning('music rejected: %s', reason)`. 같은 이유는 30초에 한 번까지만 남긴다.

**role별 처리**
- `music`, `music_check`는 `role == 'publish'`이고 `state['publisher'] is ws`일 때만 처리한다. 그 밖에는 무시하고 True를 돌려준다.
- `music_resend`는 `role == 'view'`일 때 `send_music(ws, state)`를 부른다.

**relay 연결**
- 교체(`stale is not None`): `await clear_music(state)`
- publisher 종료: `await broadcast(state, '{"active":false,...}')` **바로 앞**에서 `await clear_music(state)`
- view 입장: `await send_music(ws, state)`

- [ ] **Step 1: 실패하는 테스트 작성.** `test_display_diagnostics.py`처럼 `TestClient`와 `ROOM='0123456789abcdef'`를 쓴다. `A`는 Global Constraints의 예시 A를 `music` 메시지로 만든 것이다(`rev:1, playing:True, position:84, duration:220`).
  - `test_digest_vectors`
    - `music_digest(A) == '66b8f484'`
    - B → `'993c66fe'`
    - `music_digest(None) == music_digest({'song': None}) == 'd5a502e9'`
  - `test_parse_music`
    - A는 통과하고 알 수 없는 키 `'x'`는 결과에서 빠진다.
    - 다음은 각각 `(None, 이유)`:

      | 바꾼 값 | 이유 |
      |---|---|
      | volume 151 | `'layers'` |
      | muted 1 | `'layers'` |
      | 같은 stem 두 번 | `'layers'` |
      | 레이어 17개 | `'layers'` |
      | stem `'a\x00'` | `'layers'` |
      | master 101 | `'master'` |
      | title 101자 | `'title'` |
      | song `'../x'` | `'song'` |
      | rev True | `'rev'` |
      | position `float('nan')` | `'position'` |

    - stem `'보컬'`은 통과한다.
  - `test_forward_and_late_viewer`
    - viewer1 연결 → 폰이 A를 보내면 viewer1이 같은 내용을 받는다.
    - viewer2가 나중에 연결하면 첫 메시지로 A를 받는다.
  - `test_check_ok_behind_rejected`
    - A → check `{rev:1, digest:'66b8f484'}` → viewer가 `server == 'ok'`를 받는다.
    - check `rev 2` → 폰이 `{'type':'music_resend'}`, viewer가 `'behind'`를 받는다.
    - `rev 3`, volume 151로 보낸 뒤 check `rev 3` → viewer가 `'rejected: layers'`를 받는다(2초 제한 때문에 폰 resend는 이 테스트에서 확인하지 않는다).
  - `test_view_resend`: viewer가 `{'type':'music_resend'}`를 보내면 A를 받는다.
  - `test_publisher_leaves_clears_music`: 폰 연결을 닫으면 viewer가 `{'type':'music','rev':0,'song':None}`을 받고, 이어서 `{'active':False,'cells':[]}`를 받는다.
  - `test_publisher_replaced_clears_music`: 두 번째 publish 연결을 열면 viewer가 `song None`을 받는다. 새 연결이 A를 보내면 viewer가 A를 받는다.
  - `test_viewer_cannot_publish_music`: viewer가 보낸 `music`은 다른 viewer에게 가지 않는다.
- [ ] **Step 2: 실패 확인.** `cd server && python -m unittest tests.test_display_music -v` → `ModuleNotFoundError: app.display.music`
- [ ] **Step 3:** 위 Interfaces대로 `music.py`를 구현하고 relay에 연결한다.
- [ ] **Step 4: 통과 확인.** `python -m unittest tests.test_display_music -v` → 8 tests OK
- [ ] **Step 5: 회귀 확인.** `python -m unittest tests.test_projection tests.test_display_diagnostics tests.test_camera_preview tests.test_webcam_recordings -v` → 모두 OK

---

### Task 2: 폰 음악 메시지 만들기 (순수)

**Files:**
- Create: `app/src/projection/musicLink.ts`
- Create: `app/scripts/test-music-link.cjs`
- Modify: `app/package.json` (`"test:music-link": "node scripts/test-music-link.cjs"`)

**Interfaces:**
- Consumes: `Mix` (`app/src/audio/mix.ts`)
- Produces:
  ```ts
  export type MusicLayer = { stem: string; volume: number; muted: boolean; solo: boolean };
  export type MusicState = { song: string; title: string; playing: boolean; position: number; duration: number; master: number; layers: MusicLayer[] };
  export type MusicOut = { type: 'music'; rev: number; song: null } | ({ type: 'music'; rev: number } & MusicState)
                       | { type: 'music_check'; rev: number; song: string | null; digest: string };
  export function musicState(input: { song: string; title: string; playing: boolean; position: number; duration: number; master: number; mix: Mix }): MusicState;
  export function musicDigest(state: MusicState | null): string;
  export function createMusicLink(): { next(state: MusicState | null, now: number): MusicOut[]; resend(): void };
  ```

**변환 규칙 (`musicState`)**
- `volume = clamp(round(v × 100), 0, 150)`, `master = clamp(round(m × 100), 0, 100)`
- `position`, `duration`은 소수 첫째 자리로 반올림한다.
- `title`은 앞 100자만 쓴다.
- `layers`는 `Object.keys(mix)` 순서로 앞 16개만 쓴다.

**보내기 규칙 (`createMusicLink`)**
- `next`는 이전에 보낸 상태와 `JSON.stringify`가 다르거나 `resend()`가 걸려 있으면 `rev+1`로 `music`을 넣는다.
- 마지막 check에서 2000ms가 지났으면 check를 넣는다. 첫 호출은 둘 다 넣는다.
- 순서는 `music`이 먼저다.
- check의 `rev`와 `digest`는 마지막으로 **보낸** 상태의 것이다.
- UTF-8 바이트는 `unescape(encodeURIComponent(s))`로 얻는다(Hermes와 Node 모두 동작).

- [ ] **Step 1: 실패하는 테스트 작성.** `test-music-data.cjs`처럼 `load('src/projection/musicLink.ts')`를 쓴다.
  - digest: 예시 A/B/C → `66b8f484` / `993c66fe` / `d5a502e9`
  - `musicState`
    - `{vocals:{volume:1.2,…}}` → volume `120`
    - `1.509` → `150`(최대값)
    - master `.8` → `80`
    - position `12.345` → `12.3`
    - 120자 title → 100자
    - 레이어 17개 → 16개
  - `createMusicLink`, 같은 상태 S로 차례대로:

    | 호출 | 결과 |
    |---|---|
    | `next(S, 0)` | `music` rev1, `music_check` rev1 digest(S) |
    | `next(S, 250)` | `[]` |
    | `next(S, 2000)` | check rev1만 |
    | `next(S′, 2100)`, S′ = 볼륨 바뀜 | `music` rev2만 |
    | `resend()` 후 `next(S′, 2200)` | `music` rev3 |
    | `next(null, 2300)` | `{type:'music', rev:4, song:null}` |
    | `next(null, 4300)` | check `rev:4`, `digest:'d5a502e9'`, `song:null`만 |
- [ ] **Step 2: 실패 확인.** `cd app && npm run test:music-link` → 모듈이 없어서 실패
- [ ] **Step 3:** 위 시그니처와 규칙대로 구현한다.
- [ ] **Step 4: 통과 확인.** `npm run test:music-link` → `PASS: …` 한 줄

---

### Task 3: 폰에서 보내기 연결

**Files:**
- Modify: `app/src/features/tracking/ProjectionCard.tsx`
  - props
  - 연결 `useEffect` 안의 `onmessage`와 250ms 타이머
- Modify: `app/src/features/tracking/WebcamControls.tsx` (`Props`와 `ProjectionCard` 넘기기)
- Modify: `app/src/screens/PlayerScreen.tsx` (`<WebcamControls … getDebug=…>` 옆)

**Interfaces:**
- Consumes: Task 2의 `musicState`, `createMusicLink`, `MusicState`
- Produces: prop `getMusic?: () => MusicState | null` (ProjectionCard, WebcamControls)

- [ ] **Step 1: 기준선.** `cd app && npx tsc --noEmit 2>&1 | grep -c "error TS"`. 숫자를 적어 둔다(이미 있는 오류 수).
- [ ] **Step 2: ProjectionCard**
  - `getMusic`을 `debugCallback`과 같은 방식(ref + useEffect)으로 둔다.
  - 연결 effect 안에서 `const music = createMusicLink();`를 `socket.onmessage`보다 먼저 만든다.
  - `onmessage`의 맨 앞에 `if (packet.type === 'music_resend') { music.resend(); return; }`를 둔다.
  - 타이머에서 움직임 패킷을 보낸 뒤 이렇게 보낸다: `for (const m of music.next(musicCallback.current?.() ?? null, now)) socket.send(JSON.stringify(m));`
- [ ] **Step 3: WebcamControls**
  - `Props`에 `getMusic?: () => MusicState | null`를 넣는다.
  - `ProjectionCard`에 `getMusic={props.getMusic}`로 넘긴다.
- [ ] **Step 4: PlayerScreen.** 렌더 때의 `mix`, `master`, `duration`, `name`을 쓴다(ref가 매 렌더 새 함수를 받는다).
  ```
  getMusic={() => loadedPlayer ? musicState({ song: job.id, title: name, playing: loadedPlayer.playing, position: loadedPlayer.position, duration, master, mix }) : null}
  ```
- [ ] **Step 5: 확인**
  - `npx tsc --noEmit 2>&1 | grep -c "error TS"` → Step 1의 숫자와 같다.
  - `npx tsc --noEmit 2>&1 | grep -E "ProjectionCard|WebcamControls|PlayerScreen|musicLink"` → 출력 없음
  - `npm run test:music-link` → PASS

---

### Task 4: 디스플레이 음악 데이터 (순수)

**Files:**
- Create: `server/app/static/display/music-data.js` (`import` 없음)
- Create: `app/scripts/test-display-music.cjs`
- Modify: `app/package.json` (`"test:display-music": "node scripts/test-display-music.cjs"`)

**Interfaces:**
- Produces:
  - `musicDigest(state)`: Task 2와 같은 결과
  - `layerRows(state) → [{stem, volume, fill, muted, solo, audible}]`
    - `fill = min(volume,150)/150`
    - `audible = !muted && (!anySolo || solo)`. 폰 `layerGain > 0`과 같다(볼륨 0은 들리지 않음으로 본다).
  - `stemName(stem, words) → words.stems?.[stem] ?? stem`
  - `formatTime(s) → 'm:ss'`
  - `songLine(state, words)`
    - 보통: `` `${title} · ${formatTime(position)} / ${formatTime(duration)} · ${words.master} ${master}%` ``
    - `duration ≤ 0`이면 가운데 시간을 뺀다: `` `${title} · ${words.master} ${master}%` ``
  - `createMusicReceiver({ send, onState, now = () => Date.now() })`
    - `receive(packet) → boolean`
    - `state() → MusicState | null`
    - `status() → { rev, ageS, server, local }`
      - `local`: `'ok' | 'resending' | 'waiting'`
      - `server`: 마지막 check의 `server` 값, 없으면 `'—'`
  - `DEMO_MUSIC`
    - `{song:'demo', title:'Midnight Run', playing:true, position:84, duration:220, master:80, layers:[…]}`
    - 레이어 7개, 순서대로: vocals 100, drums 120, bass 90(muted), electric_guitar 60, synthesizer 80, strings 40, piano 100

**받기 동작 (`receive`)**
- `music`: 상태를 저장한다(`song:null`이면 null). 시각을 기록하고 `onState(state)`를 부른다. true를 돌려준다.
- `music_check`
  - 자기 `rev`와 digest가 check와 같으면 `local='ok'`.
  - 다르면 `send({type:'music_resend'})`, `local='resending'`.
  - true를 돌려준다.
- 그 밖의 패킷: false

- [ ] **Step 1: 실패하는 테스트 작성.** `test-inspection.cjs`처럼 파일을 읽어 data URL로 `import()`한다.
  - digest: A/B/C 세 예시 값
  - `layerRows`
    - drums 솔로 → 들리는 것은 drums 하나
    - 솔로 둘 → 둘 다 들림
    - 솔로이면서 음소거 → 들리지 않음
    - 모두 음소거 → 전부 들리지 않음
    - volume 150 → `fill 1`
  - `stemName('보컬', {stems:{}})` → `'보컬'`
  - `songLine`
    - 보통 → `'Midnight Run · 1:24 / 3:40 · Master 80%'`
    - `duration 0` → `'Midnight Run · Master 80%'`
  - receiver
    - `music` → `onState`가 같은 상태로 불림, true
    - 맞는 check → `send` 안 불림, `status().local === 'ok'`
    - digest가 다른 check → `send`가 `{type:'music_resend'}`로 불림, `'resending'`
    - `song:null` → `state() === null`
    - `{cells:[…]}` → false
- [ ] **Step 2: 실패 확인.** `cd app && npm run test:display-music` → 파일이 없어서 실패
- [ ] **Step 3:** 위 Interfaces대로 구현한다.
- [ ] **Step 4: 통과 확인.** `npm run test:display-music` → `PASS: …`

---

### Task 5: 오른쪽 패널 (레이어 목록, 접기, 디버그 줄)

**Files:**
- Create: `server/app/static/display/panel.js`
- Modify: `server/app/display.html`
  - `#stage` 안 `#notice` 앞에 `<aside id="panel">`과 `<button id="panel-tab">`
  - `#debug` 안 `#debug-room` 뒤에 `<dl id="debug-music"></dl>`
- Modify: `server/app/static/display/display.css` (Design values와 패널 스타일)
- Modify: `server/app/static/display/messages.js` (`panel` 묶음, en/ko)
- Modify: `server/app/static/display/main.js`
- Modify: `docs/DISPLAY_DESIGN.md` (새 절 "오른쪽 패널")

**Interfaces:**
- Consumes: Task 4의 `layerRows`, `stemName`, `songLine`, `createMusicReceiver`, `DEMO_MUSIC`
- Produces (`panel.js`): `createPanel({ getWords }) → { setMusic(state|null), render(), toggle(), camera }`
  - `camera`는 Task 6에서 채운다. 이 태스크에서는 `{ show(on){}, visible(){ return false }, draw(){} }`로 둔다.

**마크업** (`#panel`)
- `header.panel-head`: `h2#panel-title`과 `button#panel-fold`
- `p#panel-song`
- `div#panel-list`
- `figure#panel-camera.hidden`: `canvas#panel-camera-canvas`(320×240)와 `figcaption`(`i#panel-camera-dot`, `span#panel-camera-text`)

**레이어 행** (폰 `CompactLayerMixer`의 어두운 버전)
- 바깥: `div.layer-row`
  - 테두리 1px `var(--panel-row-border)`, 둥글기 16, 좌우 여백 16, 최소 높이 44(모두 프레임 px × `--px`)
- 안쪽, 왼쪽부터:
  - `span.layer-name`: 폭 24%, 한 줄 말줄임. 들리지 않으면 `var(--panel-sub)`.
  - `span.layer-chip`: Mute/Solo가 켜졌을 때만 있다.
  - `span.layer-bar`: 빈 부분 `--panel-track`, 채운 부분 `--panel-fill`이 폭 `fill×100%`, 손잡이 `--panel-thumb`.
  - `span.layer-value`: `${volume}%`
- 레이어 구성(stem 목록)이 바뀔 때만 행을 다시 만든다. 그렇지 않으면 글자와 폭만 바꾼다(초당 4번 레이아웃을 다시 만들지 않기 위해서).

**Design values** (기본값)

| 이름 | 기본값 |
|---|---|
| `--panel-width` | `307` |
| `--panel-bg` | `#1b1733cc` |
| `--panel-blur` | `6` |
| `--panel-edge` | `#ffffff1a` |
| `--panel-text` | `#f1eeff` |
| `--panel-sub` | `#a9a3c9` |
| `--panel-row-border` | `#d7d1ff40` |
| `--panel-track` | `#ffffff24` |
| `--panel-fill` | `#bcaeff` |
| `--panel-thumb` | `#8e7dff` |
| `--panel-chip-bg` | `#705df940` |
| `--panel-chip-text` | `#d7d1ff` |
| `--panel-title-size` | `18` |
| `--panel-name-size` | `14` |
| `--panel-value-size` | `11` |
| `--panel-row-gap` | `10` |

- 패널은 `position:absolute; top:0; right:0; bottom:0; width:calc(var(--panel-width)*var(--px)); z-index:6`.
- 배경은 `backdrop-filter: blur(calc(var(--panel-blur)*var(--px)))`.
- `#panel-list`는 `overflow-y:auto; scrollbar-width:thin; min-height:0`이고, 아래쪽은 패널 바탕색으로 흐려지는 그라데이션(시안 `.lp-list::after`)을 둔다.
- 카메라 칸이 보일 때도 레이어 7개가 스크롤 없이 들어오게 행 높이와 간격을 맞춘다.

**글자** (`messages.js`의 `panel` 묶음)

| 키 | en | ko |
|---|---|---|
| `title` | `'Layer volume'` | `'레이어 볼륨'` |
| `fold` | `'Fold ›'` | `'접기 ›'` |
| `tab` | `'‹ Music layers'` | `'‹ 음악 레이어'` |
| `master` | `'Master'` | `'마스터'` |
| `empty` | `'Open a song on the phone to see its layers.'` | `'폰에서 곡을 열면 레이어가 나타나요.'` |
| `mute` | `'Mute'` | `'음소거'` |
| `solo` | `'Solo'` | `'솔로'` |

- `stems`
  - en: 폰 `STEM_LABELS` 그대로(`app/src/theme.ts`)
  - ko:

    | stem | ko |
    |---|---|
    | vocals | 보컬 |
    | instrumental | 반주 |
    | drums | 드럼 |
    | bass | 베이스 |
    | other | 나머지 |
    | guitar | 기타 |
    | electric_guitar | 일렉 기타 |
    | acoustic_guitar | 어쿠스틱 기타 |
    | synthesizer | 신디사이저 |
    | strings | 현악기 |
    | wind | 관악기 |
    | lead_vocals | 리드 보컬 |
    | backing_vocals | 코러스 |
    | piano | 피아노 |

- `camera`
  - `whole`: `'Whole body in view'` / `'몸 전체가 잘 보여요'`
  - `partial`: `'Part of the body is out of view'` / `'몸 일부가 화면 밖이에요'`
  - `none`: `'Step into view'` / `'화면 안으로 들어와 주세요'`

**접기**
- localStorage `eight.panel`: `'0'`이면 접힘, 그 밖(없음 포함)은 펴짐.
- 접히면 `#panel`에 `.folded`(숨김)를 달고 `#panel-tab`을 보인다.
- `#panel-fold`, `#panel-tab`의 click과 `M` 키가 `toggle()`이다.

**main.js**
- `const panel = createPanel({ getWords: T });`
- `const music = createMusicReceiver({ send, onState: (s) => { if (!isDemo) panel.setMusic(s); } });`
- `view.onmessage`의 맨 앞에서 `if (music.receive(packet)) return;`. `inspector.receive`보다 먼저다.
- 데모(`isDemo`)이면 `panel.setMusic(DEMO_MUSIC)`.
- `applyLang()`에서 `panel.render()`.
- `keydown`에 `else if (k === 'm') panel.toggle();`
- 디버그 창이 열려 있으면 1초마다 `fill($('debug-music'), …)`를 부른다. 줄은 이 셋이다.
  - `['Music state', \`rev ${rev} · ${ageS}s ago\`]`
  - `['Server check', server]`
  - `['This screen', local]`

- [ ] **Step 1:** 위 내용을 구현한다.
- [ ] **Step 2: 데모 화면 확인**
  - Task 0의 서버를 띄운다.
  - `"<Edge>" --headless=new --window-size=1280,720 --screenshot=<scratchpad>/panel-demo.png http://127.0.0.1:8000/display/demo`로 스크린숏을 찍고 Read로 본다.
  - 기대
    - 오른쪽에 반투명 패널과 "Layer volume" 제목이 있다.
    - 곡 줄은 `Midnight Run · 1:24 / 3:40 · Master 80%`다.
    - 행이 7개 있다.
    - bass는 흐리고 Mute 표시가 있다.
    - drums 막대는 80%만큼 찼다.
- [ ] **Step 3: 보기 전용 화면 확인.** `/display/0123456789abcdef`를 스크린숏으로 찍는다. 기대: 목록 자리에 "Open a song on the phone to see its layers." 한 줄.
- [ ] **Step 4:** `docs/DISPLAY_DESIGN.md`에 "오른쪽 패널" 절을 쓴다(위 Design values 표, `M` 키, 접힘 기억).
- [ ] **Step 5: 회귀 확인.** `cd app && npm run test:display-music && node scripts/test-inspection.cjs` → 둘 다 PASS

---

### Task 6: 카메라 칸

**Files:**
- Create: `server/app/static/display/skeleton.js` (`import` 없음)
- Create: `app/scripts/test-display-camera.cjs`
- Modify: `app/package.json` (`"test:display-camera": "node scripts/test-display-camera.cjs"`)
- Modify: `server/app/static/display/reader.js`
  - `drawDebug`의 뼈대 그리기를 `drawSkeleton`으로 바꾼다.
  - `startReader` 인자에 `panelCamera`를 받는다.
  - `read()` 끝에 패널 그리기를 넣는다.
- Modify: `server/app/static/display/panel.js` (`camera` 구현)
- Modify: `server/app/static/display/main.js` (`startReader({…, panelCamera: panel.camera})`, `panel.camera.show(webcam || isDemo)`)

**Interfaces:**
- Produces (`skeleton.js`):
  - `BODY_POINTS = [0, 11, 12, 23, 24, 27, 28]`: 코, 어깨 둘, 엉덩이 둘, 발목 둘
  - `bodyInFrame(lm) → 'whole' | 'partial' | 'none'`
    - `lm`이 없으면 `'none'`
    - BODY_POINTS가 모두 visibility(`p[2]`) ≥ 0.5이고 x·y가 0~1 안이면 `'whole'`
    - 그 밖은 `'partial'`
  - `drawSkeleton(g, lm, w, h, edges)`: 지금 `drawDebug`의 선 그리기를 그대로 옮긴다. 색 `#b7a6f0`, 잘 안 보이는 관절은 `#b7a6f040`, 굵기 `max(3, w/160)`, 둥근 끝.
- Produces (`panel.camera`):
  - `show(on: boolean)`: 칸과 상태 줄을 보이거나 숨긴다
  - `visible() → boolean`: show 상태이고 패널이 펴져 있을 때 true
  - `draw({ frame, video, mirrored })`
    - `video`가 있으면 4:3으로 `drawImage`하고, 없으면(데모) `#120f22`로 채운다.
    - 그 위에 `drawSkeleton`으로 뼈대를 그린다.
    - `mirrored`이면 캔버스에 CSS `scaleX(-1)`를 준다.
    - 상태 줄은 250ms에 한 번 `bodyInFrame(frame.pose?.lm)` 결과로 바꾼다. 점 색: whole `#7ee2b8`, partial `#ffd27a`, none `#ff8fa3`.

**reader 연결:** `read()`의 끝에서
```
if (panelCamera?.visible()) panelCamera.draw({ frame, video: isDemo ? null : video, mirrored: camera })
```
`camera`는 reader 안의 웹캠 켜짐 변수다.

- [ ] **Step 1: 실패하는 테스트 작성** (`test-display-camera.cjs`, data URL import). `lm`은 33개 `[x,y,vis]`를 만들고 필요한 점만 바꾼다.

  | 입력 | 기대 |
  |---|---|
  | `bodyInFrame(null)` | `'none'` |
  | 7점 모두 (0.5, 0.5, 0.9) | `'whole'` |
  | 발목(27) visibility 0.3 | `'partial'` |
  | 발목(28) y 1.05 | `'partial'` |
  | 코(0) x −0.01 | `'partial'` |

- [ ] **Step 2: 실패 확인.** `cd app && npm run test:display-camera` → 실패
- [ ] **Step 3:** `skeleton.js`, reader, panel, main을 구현한다.
- [ ] **Step 4: 통과 확인.** `npm run test:display-camera` → PASS
- [ ] **Step 5: 화면 확인**
  - `/display/demo` 스크린숏: 패널 아래에 가상 댄서 뼈대와 상태 줄이 있고, 레이어 7개가 스크롤 없이 모두 보인다.
  - `/display/0123456789abcdef` 스크린숏: 카메라 칸이 없다.
  - 디버그 창(D)의 뼈대 그림이 전과 같은지는 브라우저에서 데모를 열고 D로 확인한다.

---

### Task 7: v12 캐릭터

**Files:**
- Create: `server/app/static/display/limb-shares.js` (`import` 없음)
- Create: `server/app/static/display/character-math.js` (`import` 없음)
- Create: `server/app/static/display/character.js`
- Delete: `server/app/static/display/orbit.js`
- Modify: `server/app/static/display/eight-colors.js` (비율 고르기를 `limbShares`로)
- Modify: `server/app/static/display/guide.js` (`createOrbit` → `createCharacter`, 반환값에 `setShares`, `setEffects`)
- Modify: `server/app/display.html`
  - `#orbit-back`, `#orbit-front` svg와 `#character` div를 지운다.
  - `<canvas id="character-back" class="scene character-canvas">`를 `.eight-shadow` svg 앞에 둔다.
  - `<canvas id="character-front" class="scene character-canvas front">`를 8 svg 뒤에 둔다.
  - `#bar`의 `#labels-toggle` 뒤에 `button#fx-ghost`, `#fx-comet`, `#fx-spark`(`.chip`)를 둔다.
- Modify: `server/app/static/display/display.css`
  - `.character…`, `.orbit-track…` 규칙을 지운다.
  - `.character-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}`, `.character-canvas.front{z-index:3}`
  - Design values: `--buddy-width`를 지우고 아래 값을 넣는다.
- Modify: `server/app/static/display/messages.js` (`fx` 묶음, en/ko)
- Modify: `server/app/static/display/main.js`
- Modify: `docs/DISPLAY_DESIGN.md` ("캐릭터와 궤도" 표)
- Create: `app/scripts/test-display-character.cjs`
- Modify: `app/package.json` (`"test:display-character": "node scripts/test-display-character.cjs"`)

**Interfaces:**
- Produces (`limb-shares.js`): `limbShares(data, w) → {arm_l, arm_r, leg_l, leg_r} | null`
  - 지금 `eight-colors.js`의 비율 고르기와 똑같이 고른다:
    1. `timelineUsage` 키가 있으면 `.shares`
    2. `latestTakeUsage` 키가 있으면 `.shares`
    3. `projectRecordedUsage` 키가 있으면 그 값
    4. 아니면 `body.limbs`를 `body.limbsNow`와 `w`로 섞은 값
    5. 아니면 `body.upper/2`, `body.lower/2`
  - 없으면 null이다. 값이 null이면 null을 돌려준다.
- Produces (`character-math.js`):
  - `DESIGN_TILT = -18.18`, `MAX_TILT = 30`
  - `targetTilt(shares) → number`
    - `shares`가 null이면 `DESIGN_TILT`
    - 아니면 `-MAX_TILT * clamp(d / 0.4, -1, 1)`, `d = (arm_r + leg_l) − (arm_l + leg_r)`
  - `EFFECT_DEFAULTS = {ghost:'prev', comet:'prev', spark:'tail'}`
  - `nextEffect(at)`: `'prev'→'tail'→'off'→'prev'`
  - `readEffects(raw: string | null) → {ghost, comet, spark}`: JSON을 읽고, 알 수 없는 값은 기본값으로 둔다.
- Produces (`character.js`):
  - `createCharacter({ onSettled }) → { setTalking(on), setEnabled(on), setShares(shares | null), setEffects(fx) }`
  - `setTalking`과 `setEnabled`는 지금 `createOrbit`과 같은 뜻이다.
- Produces (`guide.js`): `createGuide(...)` → `{ setHold, showGuide, setShares, setEffects }`

**캐릭터 이식 규칙** (시안 `ghost-style-v12.html`의 `<script>`, 109~597줄)
- 몸 모양, 척추 체인, 리듬(`SOFT`, `pushShape`), 투명도 일렁임, 효과 세 가지의 그리기를 그대로 옮긴다.
- 시안 전용인 것은 빼거나 바꾼다.

  | 시안 | 디스플레이 |
  |---|---|
  | `PRESETS`, `setUsage` | `setShares` + `targetTilt` |
  | 버튼·슬라이더 | 디자인 값 |
  | `zoom` | `1`로 고정 |
  | `tracks`, `lineOn` | 없음(궤도 선 없음) |
  | `$('g7-tilt')` | 없음 |
  | `bubble` 위치 | `#guide`의 `left`, `top` |

- **말풍선 위치:** `left = hx/1280×100%`. `top`은 `(hy − (R0 − EYE_TO_CENTER) × U − var(--bubble-gap))` 프레임 px를 %로 바꾼 값이다. `[hx, hy] = point(home, tilt)`.
- **기울기:** 말하는 동안은 기울기를 멈춘다(시안 그대로). 그래서 말풍선이 캐릭터에서 떨어지지 않는다.
- **도착:** 지금 `orbit.js`의 방식을 쓴다. Hermite, `ms = clamp(distance/speed×1000, 250, 2000)`, `u === 1`이면 `onSettled()`.
- **궤도 수치:** `numbers('--orbit')`와 `numbers('--orbit-home')`를 읽는다. 시안의 상수 `CX, CY, RX, RY, PERIOD, HOME`을 대신한다.
- **조절 값 Design values**

  | 이름 | 기본값 | 시안 변수 |
  |---|---|---|
  | `--character-stretch` | `1` | `stretchGain` |
  | `--character-swing` | `30` | `maxSwing` |
  | `--character-curl` | `1` | `curlGain` |
  | `--character-wave` | `1` | `waveGain` |
  | `--character-comet-length` | `1.2` | `trailGain` |
  | `--character-sparkles` | `1` | `sparkGain` |
  | `--character-afterimage-length` | `1.2` | `ghostLen` |

- **움직임 줄이기(`prefers-reduced-motion`):** 말하는 자리에 효과 없이 한 장만 그리고, 애니메이션 루프를 돌리지 않는다. 설정이 바뀌면 다시 판단한다.
- **숨은 탭:** 루프를 멈추고, 돌아오면 `last=0`으로 다시 시작한다(orbit.js와 같다).
- **`setEnabled(false)`:** 두 캔버스를 지우고 멈춘다.
- **크기 변경:** `ResizeObserver(stage)`로 캔버스 크기를 `stage 크기 × devicePixelRatio`로 맞춘다.

**main.js**
- `render(data)`에서 `setShares(limbShares(data, eightNow()))`, `clear()`에서 `setShares(null)`.
  - `eightNow()`는 `eight-colors.js`가 읽는 `--eight-now` 값이다. 같은 계산을 export해서 함께 쓴다.
- fx 칩
  - 시작할 때 `readEffects(localStorage 'eight.fx')`를 `setEffects`로 넘긴다.
  - 칩을 누르면 `nextEffect`로 바꾸고 저장한 뒤 `setEffects`를 부른다.
  - 칩 글자는 `` `${w.fx.ghost} · ${w.fx[at]}` ``이고, `applyLang`에서 바꾼다.

**`fx` 글자**

| 키 | en | ko |
|---|---|---|
| `ghost` | `'Afterimage'` | `'잔상'` |
| `comet` | `'Comet tail'` | `'별똥별 꼬리'` |
| `spark` | `'Sparkles'` | `'반짝이'` |
| `prev` | `'last spot'` | `'직전 자리'` |
| `tail` | `'tail'` | `'꼬리'` |
| `off` | `'off'` | `'끄기'` |

- [ ] **Step 1: 실패하는 테스트 작성** (`test-display-character.cjs`, 두 순수 모듈을 data URL import)
  - `targetTilt`

    | 입력 | 기대 |
    |---|---|
    | null | `-18.18` |
    | 고르게(.25씩) | `Math.abs(결과) < 1e-9`(`-0`이 나오므로 `assert.equal(…, 0)`을 쓰지 않는다) |
    | arm_r .55, 나머지 .15 | `-30` |
    | arm_l .55, 나머지 .15 | `30` |
    | arm_r .7, leg_l .3, 나머지 0 | `-30`(한계) |
    | arm_r .35, 나머지 (1−.35)/3 | ≈ `-10` (±0.01) |

  - `limbShares`

    | 입력 | 기대 |
    |---|---|
    | `{body:{limbs:L, limbsNow:N}}`, w .7 | 각 값 `.3L+.7N` |
    | `{timelineUsage:{shares:S}}` | `S` |
    | `{timelineUsage:null}` | null |
    | `{latestTakeUsage:{shares:S}}` | `S` |
    | `{body:{upper:.6, lower:.4}}` | arm .3, leg .2 |
    | null | null |

  - effects
    - `nextEffect`: `'prev'→'tail'→'off'→'prev'`
    - `readEffects(null)`와 `readEffects('nope')` → 기본값
    - `readEffects('{"ghost":"off","spark":"x"}')` → `{ghost:'off', comet:'prev', spark:'tail'}`
- [ ] **Step 2: 실패 확인.** `cd app && npm run test:display-character` → 실패
- [ ] **Step 3:** `limb-shares.js`와 `character-math.js`를 구현하고, `eight-colors.js`가 `limbShares`를 쓰게 바꾼다.
- [ ] **Step 4: 통과 확인.** `npm run test:display-character` → PASS
- [ ] **Step 5:** `character.js`를 이식하고 `guide.js`, html, css, main, messages를 바꾼다. `orbit.js`를 지운다. `grep -rn "orbit.js\|createOrbit\|buddy-width" server/app` → 출력 없음.
- [ ] **Step 6: 화면 확인 (스크린숏)**
  - `/display/demo`를 1280×720과 1920×1080 두 크기로 찍는다. 캐릭터가 8 둘레에 그려지고, 패널과 함께 크기가 맞는다.
  - `--force-prefers-reduced-motion`을 붙여 찍는다. 캐릭터가 말하는 자리(왼쪽 아래 궤도)에 있다.
- [ ] **Step 7: 브라우저에서 데모로 눈으로 확인** (headless로는 움직임을 볼 수 없다)
  - 춤이 시작되면 궤도가 많이 쓴 쪽으로 기운다.
  - fx 칩 세 개가 직전 자리 → 꼬리 → 끄기로 돈다. 새로고침해도 유지된다.
  - 데모의 제안이 나오면 캐릭터가 말하는 자리로 가서 멈추고, 말풍선이 캐릭터 머리 위에 붙는다.
  - 창 크기를 바꾸거나 전체 화면(F11)으로 바꿔도 캐릭터와 패널이 맞게 다시 그려진다.
- [ ] **Step 8:** `docs/DISPLAY_DESIGN.md`의 "캐릭터와 궤도" 표를 고친다.
  - `--buddy-width`를 지운다.
  - `--character-*` 7개와 기울기 규칙을 쓴다.
  - fx 칩 설명을 넣는다.
  - "궤도 선은 그리지 않는다"를 적는다.

---

### Task 8: 성능과 마무리 확인

**Files:**
- Modify: 이 계획 맨 아래 "측정 기록"

- [ ] **Step 1: 측정.** `node scripts/display-perf.cjs http://127.0.0.1:8000/display/demo`. 패널은 펴진 기본 화면이고 디버그 창은 닫혀 있다.
  - 기대: Task 0 기준선 + 5%p 이하
  - 넘으면 이 순서로 하나씩 적용하고 다시 잰다.
    1. `--panel-blur: 0`을 기본값으로
    2. `panel.camera.draw`를 66ms에 한 번으로
    3. `character.js`에서 반짝이 개수 상한 260 → 120, 잔상 복사본 수 절반
- [ ] **Step 2: 전체 테스트**
  - `cd server && python -m unittest discover -s tests -p "test_*.py"` → 실패 0(librosa가 없어서 건너뛰는 것은 그대로 적는다)
  - `cd app && npm run test:music-link && npm run test:display-music && npm run test:display-camera && npm run test:display-character && npm run test:tracking && node scripts/test-inspection.cjs` → 모두 PASS
  - `npx tsc --noEmit` 오류 수가 Task 3 Step 1과 같다.
- [ ] **Step 3: 성원의 변경 합치기.** `git fetch && git merge origin/main`. 충돌이 나면 성원의 기능을 살리고, Step 2를 다시 돌린다.
- [ ] **Step 4: 보고.** 측정 숫자(전/후), 통과한 테스트, 실제 폰 확인을 하지 못했다면 남은 확인 항목(스펙 "실제 폰으로 확인")을 사용자에게 알린다.

## 측정 기록
- 기준선 (`2011db8`, `/display/demo`, 디버그 창 닫힘): 14.9%, 16.2% (20초씩 두 번, headless Edge 1280×720)
- 바꾼 뒤 (패널 펴짐, 효과 기본값): 26.2%, 25.8% (같은 때 다시 잰 기준선: 14.6%, 14.6%). 예산(기준선 +5%p = 19.6%)을 넘는다.
  - 처음 이식했을 때 63–68%였다. 같은 그림을 그리는 최적화로 줄였다: 혜성 꼬리·몸 빛을 그린 부분에만 적용, 윤곽 곡선을 한 번만 계산해 Path2D로 재사용, 몸 굽힘 검사를 슬라이딩 최댓값으로, 반짝이 빛을 미리 그린 그림으로 찍기, 혜성의 앞뒤 캔버스 분리.
  - 계획의 줄이기 순서를 적용해 쟀다: ① `--panel-blur: 0` → 변화 없음(블러는 메인 스레드가 아니라 합성기에서 돈다) → 되돌림 ② 카메라 칸 66ms마다 → 약 −0.7%p → 유지 ③ 반짝이 상한 120, 잔상 5장 → 변화 없음 → 되돌림.
  - 효과별(15초씩): 모두 끔 15.1%, 잔상만 16.2%, 혜성 꼬리(직전 자리)만 21.9%, 반짝이만 22.2%, 혜성 끔+나머지 기본 20.5%.
  - 초당 프레임: 기준선 60.1fps(25ms 넘는 프레임 0개/15초), 바꾼 뒤 59.0fps(14개/15초).
  - 헤드리스 Edge도 실제 GPU(Intel Iris Plus, D3D11)를 쓴다(WebGL renderer로 확인).
