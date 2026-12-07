# Layer Lab · Galaxy Watch 개발 버전

Android 폰 앱과 Wear OS 워치 앱을 함께 설치합니다. 폰은 음악을 재생하고 워치는 미리 받은 진동 패턴을 자신의 시계로 예약합니다.
베이스의 저음 어택, 드럼 레이어의 저음 타격(킥 추정), 또는 둘 다를 선택할 수 있습니다. 감지 기준과 ±300ms 보정도 지원합니다.

## 실행

1. 폰과 워치를 Galaxy Wearable로 페어링하고 Bluetooth로 연결합니다.
2. 폰에 `app/android/app/build/outputs/apk/debug/app-debug.apk`, 워치에 `wear/build/outputs/apk/debug/LayerLabWatch-debug.apk`를 설치합니다. 아래 ADB 명령은 장치를 연결한 뒤 실행합니다.
3. 개발용 폰 앱은 Metro가 필요합니다. `app`에서 `npx expo start --dev-client --lan`을 실행하고 폰 앱에서 해당 개발 서버를 엽니다. 맥과 폰을 같은 Wi-Fi에 연결합니다. USB 연결이면 `adb -s PHONE_SERIAL reverse tcp:8081 tcp:8081`도 사용할 수 있습니다.
4. 워치에서 **Layer Lab**을 열고, 폰에서 베이스/드럼 레이어가 있는 곡을 엽니다. 로컬 파일 가져오기에도 동작하므로 LALAL API 키가 없어도 가능합니다.
5. 폰의 **손목으로 듣는 비트 → 워치 연결하고 진동 켜기**를 누릅니다. 연결된 기기 이름과 왕복 시간을 확인합니다.
6. **진동 테스트**로 모터를 확인하고 곡을 재생합니다. 진동이 늦게 느껴지면 보정값을 음수로 조절합니다. Bluetooth 이어폰의 오디오 지연도 함께 보정해야 합니다.

```bash
adb devices -l
adb -s PHONE_SERIAL install -r app/android/app/build/outputs/apk/debug/app-debug.apk
# 워치의 무선 디버깅에서 표시되는 페어링 포트와 연결 포트는 서로 다릅니다.
adb pair WATCH_IP:PAIRING_PORT
adb connect WATCH_IP:DEBUG_PORT
adb -s WATCH_IP:DEBUG_PORT install -r wear/build/outputs/apk/debug/LayerLabWatch-debug.apk
```

Data Layer 연결에는 **두 앱의 applicationId와 서명 인증서가 같아야 합니다**.
두 앱 모두 `com.systemdesign.choreolayer`이고, 워치 debug 빌드는 Expo가 생성한 `app/android/app/debug.keystore`를 사용합니다.
배포용으로 빌드할 때도 같은 앱 서명 인증서를 사용해야 합니다. 다른 키로 서명된 기존 앱은 함께 통신할 수 없습니다.

## 빌드와 검증

JDK 17과 Android SDK가 필요합니다. 폰의 네이티브 디렉터리는 Expo가 생성합니다. 생성된 파일을 직접 수정하지 않습니다.

```bash
cd app
npx expo prebuild --platform android --no-install
npm run lint
npm run typecheck
npm run test:audio
npm run test:haptics
cd android
./gradlew :app:assembleDebug
cd ../../wear
./gradlew testDebugUnitTest assembleDebug
```

워치에는 Google Play services Data Layer를 사용하는 Kotlin 앱이 들어 있습니다. 폰 모듈은 `app/modules/watch-haptics`에 있으며 Expo가 자동 연결합니다.

## 현재 동작 범위

- 폰과 워치 앱을 **화면에 열어 둔 상태**에서 사용하는 첫 버전입니다. 화면을 끄거나 다른 앱으로 이동하면 워치 연동을 중단하고 다시 연결해야 합니다. 워치 화면은 사용 중 켜 둡니다.
- 워치가 3.5초 동안 재생 상태를 받지 못하면 진동을 자동 중지합니다. 통신 실패 시 폰에도 연결 확인 메시지를 표시합니다.
- 3회 왕복 측정 중 가장 짧은 표본으로 두 장치의 단조 시계 차이를 추정합니다. 750ms마다 현재 재생 위치를 다시 전달합니다. 진동마다 원격 명령을 보내지는 않습니다.
- 재생·일시정지·탐색·전체 곡/구간 반복을 지원합니다. 조작 반영에는 통신 지연이 있으며 샘플 단위의 싱크를 보장하지 않습니다.
- 진동은 믹서 음소거·솔로·볼륨과 독립적입니다. 최저 140ms 간격, 한 번에 35ms 진동으로 과도한 연속 진동을 줄입니다.
- 드럼 저음 분석은 별도로 분리된 킥 트랙이 아니므로 톰 등 다른 저음 타격도 잡힐 수 있습니다. 음원 특성에 따라 감지 누락·오검출이 가능합니다.
- 세기 제어를 지원하지 않는 모터는 기본 진동 세기를 사용합니다. 방해 금지 모드와 기기 설정이 진동에 영향을 줄 수 있습니다.
- 긴 패턴은 80KB를 넘으면 명확한 오류를 표시합니다. 감지 기준을 높여 패턴 크기를 줄일 수 있습니다.
- 빌드·합성 음원 테스트까지 검증했으며 실제 Galaxy Watch 진동과 오디오 출력 지연은 실기기 검증이 필요합니다.

공식 문서: [Wear OS Data Layer](https://developer.android.com/training/wearables/data/overview), [MessageClient RPC](https://developers.google.com/android/reference/com/google/android/gms/wearable/MessageClient), [진동 API](https://developer.android.com/develop/ui/views/haptics/haptics-apis).

## 워치에서 믹서 조절

폰에서 연습을 시작하면 워치 연결을 시도하고, 연결되면 워치에 레이어 이름과 볼륨이 나타납니다. 각 레이어의 슬라이더로 0~150%를 조절하거나 `−` / `+` 버튼으로 10%씩 조절할 수 있습니다. 폰은 워치의 조절 명령을 약 0.5초 간격으로 확인합니다. 각 레이어를 음소거하거나 솔로로 전환하고 전체 볼륨도 0~100%로 조절할 수 있습니다. 변경 사항은 폰의 믹서와 실제 재생에 반영됩니다.

음소거, 솔로 및 전체 볼륨 조절에는 변경된 워치 APK와 이에 대응하는 최신 폰 앱 코드가 모두 필요합니다. 폰과 워치 앱은 같은 인증서로 서명되어야 하며, 두 앱을 열어 두어야 합니다. 실제 폰·워치 조합의 터치, 통신과 지연은 실기기 확인이 필요합니다.

## 코드 구조

- `MainActivity.kt`: 화면 조립, foreground 수명, Data Layer 등록
- `WatchRpcHandler.kt`: `/layerlab/*` 경로·요청 검증·JSON 응답
- `MixerCommandQueue.kt`: 세션별 조절 명령 보관·병합·중복 녹화 방지. UI 및 JSON에 의존하지 않는 테스트 가능 코드
- `MixerPanel.kt`: 레이어·마스터 슬라이더, 뮤트/솔로, 녹화·제안 선택 UI와 3초 응답 대기 표시
- `WatchTheme.kt`: 공통 다크 색상, 버튼·여백
- `HapticController.kt`: 재생 시각·순서 검증, 진동 예약, 3.5초 무응답 감시
- `PulseTimeline.kt`: 루프·탐색·오프셋을 고려한 순수 진동 시각 계산

폰↔워치의 경로와 JSON 필드, 슬라이더 범위 및 서명 설정은 유지한다. 리팩토링된 워치 코드는 **새 APK를 설치해야** 반영된다. `assembleDebug`가 갱신하는 파일은 `build/outputs/apk/debug/LayerLabWatch-debug.apk`이며, 기존 `LayerLabWatch-eas.apk`는 별도 서명 산출물이라 이 빌드만으로 갱신되지 않는다. EAS 서명을 사용하는 폰과 테스트할 때는 기존 서명 절차를 적용한다.

## 워치 연습 화면

Record 탭의 Record / Stop recording은 폰의 촬영 명령을 사용하며 `RECORDING`이 표시되면 촬영 중입니다. `READY TO RECORD`는 폰에서 명령을 받을 수 있다는 뜻이며, 웹캠 연결을 보증하지 않습니다. 웹캠이 연결되어 있어야 실제 촬영됩니다. 시작·종료 처리 중에는 중복 입력을 잠시 막습니다.

Mixer 탭의 좌우 화살표로 Master, 각 레이어, Haptics 페이지를 선택합니다. 촬영 중에는 Mixer에서도 Record 탭에 REC가 표시됩니다. 슬라이더, −/+ 10%, M(음소거), S(솔로)를 지원하며 좁은 화면에서는 버튼 줄을 가로로 스크롤할 수 있습니다. 제안이 오면 선택한 페이지 위에 표시됩니다. 폰의 믹서 상태를 5초 동안 받지 못하면 제어가 비활성화됩니다.


### Player / Loop controls (2026-12-07)

- Player와 Loop는 같은 진행 막대를 공유합니다. 막대 이외 영역을 좌우로 스와이프하거나 하단 화살표를 눌러 페이지를 바꿉니다. 제목/시간 영역과 하단 컨트롤만 바뀝니다.
- 진행 막대를 터치하거나 드래그하면 선택한 원곡 시각으로 이동합니다. 드래그 중에는 미리보기만 하고 손을 뗄 때 탐색 명령을 한 번 전송합니다. ±5초 버튼은 UI에서 제거했습니다.
- Loop에서 원하는 위치로 이동한 뒤 Set A, 다시 이동한 뒤 Set B를 누릅니다. 촬영 중에는 탐색·구간 변경·배속 변경이 잠깁니다.
- 배속 버튼은 0.5 / 0.75 / 1 / 1.25 / 1.5×를 순환합니다. `setRate`와 `seek` 명령은 절대값을 보내며 폰은 같은 응답의 명령을 순차 처리합니다. 배속이 폰에서 확인되기 전에는 `…` 표시, 5초 동안 확인되지 않으면 안내를 표시합니다.
- 앱의 스와이프 종료를 비활성화했습니다. 뒤로/홈 하드웨어 버튼으로 나갈 수 있습니다. 이 설정은 음악 탐색과 페이지 스와이프가 앱 종료로 처리되는 충돌을 방지합니다. [Android 공식 설정 설명](https://developer.android.com/training/wearables/views/exit#disabling-swipe-to-dismiss).
- **새 워치 APK 설치 + 최신 폰 JavaScript 새로고침 모두 필요**합니다 (`controlsVersion: 5`). 네이티브 폰 모듈은 변경하지 않았습니다. 워치 APK는 기존과 같은 `build/outputs/apk/debug/LayerLabWatch-debug.apk`에 생성됩니다.

단위 테스트·컴파일까지 확인했으며 원형 화면의 실제 터치와 폰↔워치 통신은 실기기에서 확인해야 합니다.

### Control latency and playback-speed fix (2026-12-07)

`controlsVersion: 6` adds a watch → phone `commands-ready` notification. Commands remain in the session-scoped queue and are consumed once through the existing mixer RPC. The phone polls immediately on notification and publishes the resulting state after 30 ms; the original 500 ms poll remains as a fallback. Rapid notifications are coalesced and never create overlapping mixer requests. The mixer RPC has a separate native coroutine scope so blocking haptic requests cannot occupy its queue.

The phone's Watch controls card shows the last command's RPC round-trip and phone processing time. These exclude time before the RPC and are diagnostic measurements, not guaranteed end-to-end response times.

Android AudioTrack now allocates at least twice its reported minimum buffer, meeting the >1.5× minimum requirement for our maximum playback speed. Pitch remains fixed at 1.0; rejected parameters do not silently switch to pitch-changing playback. A rejected speed change also restores a previously paused output. The observed `arguments out of range` error is consistent with the previous insufficient capacity at speeds above 1×; final confirmation requires testing on the affected phone/audio route.

**Install both rebuilt native APKs**, then reload the phone's development JavaScript:

- Phone: `app/android/app/build/outputs/apk/debug/app-debug.apk`
- Watch: `wear/build/outputs/apk/debug/LayerLabWatch-debug.apk`

Tests: `node scripts/test-watch-polling.cjs`, `node scripts/test-watch-mixer.cjs`, `node scripts/test-audio.cjs` from `app`; `:stem-mixer:testDebugUnitTest` from `app/android`; `testDebugUnitTest` from `wear`.

References: [AudioTrack playback parameters / buffer size](https://developer.android.com/reference/android/media/AudioTrack#setPlaybackParams(android.media.PlaybackParams)), [MessageClient notifications](https://developers.google.com/android/reference/com/google/android/gms/wearable/MessageClient).
