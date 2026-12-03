# App source map

Expo Router + React Native 앱이다. `src/app/`는 URL 진입점만 맡고, 화면의 실제 구현은 `src/screens/`에 둔다.

| 위치 | 책임 |
| --- | --- |
| `src/app/` | 라우트와 화면 연결. `_layout.tsx`는 앱 내비게이터의 진입점 |
| `src/navigation/` | Provider 구성, 폰트 로딩, 헤더, 하단 탭, 상세 화면 push/pop 전환 |
| `src/screens/` | 페이지 단위 조립과 페이지별 상태. `HomeDashboardScreen`은 홈, `MusicLibraryScreen`은 음악 가져오기 |
| `src/components/ui/` | React Native용 기본 UI: Button, Card, Text, Input, Tabs, Icon |
| `src/components/shared/` | 여러 기능에서 사용하는 ActionButton, Empty, Disclosure, SettingsItem, VideoPreview, 브랜드 에셋 표시 |
| `src/components/layout/` | 페이지 스크롤과 반응형 여백 |
| `src/features/` | music, session, workspace, missions, community, settings, watch, tracking별 UI와 훅 |
| `src/state/` | 프로젝트·세션·기기 상태, 저장 데이터 모델·마이그레이션 |
| `src/audio/` | 레이어 재생 엔진, 동기화, 분석 캐시, 믹스·워치 명령 처리 |
| `src/tracking/` | 관절 분석 파이프라인, 집계, 디스플레이 통신. UI와 분리된 계산 코드 |
| `src/storage/` | 파일·영상 보관과 URI 수명 관리 |
| `src/service/`, `src/api.ts` | 서버 연결과 API |
| `src/agent/` | 앱 측 추천 모델·프롬프트와 의사결정 도구 |
| `src/theme.ts`, `src/ui/` | 색상·공통 스타일·SVG 데이터·표시용 메시지 변환 |

## UI 구성

[shadcn/ui](https://ui.shadcn.com/docs)의 소스 소유·조합 방식과 [React Native Reusables](https://reactnativereusables.com)의 네이티브 컴포넌트 구성을 적용했다. 웹 DOM용 shadcn 컴포넌트를 React Native에서 직접 실행하지 않는다.

현재 스타일 시스템은 `StyleSheet`다. NativeWind나 웹용 Radix를 추가하지 않았으며, RNR CLI로 생성한 프로젝트 설정은 아니다. 기존 디자인을 유지하면서 `Button`의 variant와 텍스트 스타일 컨텍스트, `Card`의 Header/Title/Description/Content/Footer 조합 API를 사용할 수 있도록 네이티브 스타일로 적응했다. 출처와 라이선스는 `src/components/ui/README.md`에 있다.

```tsx
import { Button } from './components/ui/button';
import { Card, CardTitle, CardDescription } from './components/ui/card';
import { Text } from './components/ui/text';

<Card>
  <CardTitle>Project</CardTitle>
  <CardDescription>4 layers</CardDescription>
  <Button variant="secondary" onPress={openProject}>
    <Text>Open project</Text>
  </Button>
</Card>
```

단순한 제목·아이콘 버튼에는 `components/shared/ActionButton`을 사용한다. 화면에서 앱의 Text/Input을 가져와 폰트를 일관되게 유지한다. 새 기능 전용 컴포넌트는 해당 `features/<기능>/` 아래에 둔다.

## 연습 화면

`PlayerScreen`은 오디오·워치·웹캠을 연결하는 화면 조립자다. 엔진 인스턴스와 직렬화된 재생 명령은 이 화면에서 유지한다.

- `features/session/SessionTransport.tsx`: 공통 재생바, A–B 반복, 배속, 탐색
- `features/session/useSessionRecording.ts`: take ID별 녹화 큐. 카메라는 한 번에 한 take, 정지 후 바로 다음 take 가능. 전송·변환·저장은 백그라운드에서 순서대로 자동 진행하고 take 집계는 그 take가 저장될 때만 확정
- `features/session/TakeList.tsx`: take 상태(녹화/전송/저장/완료/실패)와 Retry·Remove·Cancel
- `features/session/LayerMixer.tsx`: 레이어·마스터 볼륨
- `features/session/SessionMixerControls.tsx`: Webcam 탭의 간단한 믹서
- `features/session/DisplaySuggestion.tsx`: 서버 개입 제안과 근거 펼치기
- `features/session/SessionIdeas.tsx`: 기존 수동 아이디어·선호 축 UI
- `features/tracking/WebcamControls.tsx`: 연결된 웹캠 녹화 버튼과 디스플레이 연결
- `features/watch/`: 워치 믹서·햅틱 연결

Android 오디오는 `modules/stem-mixer/`가 로컬 레이어를 PCM 파일로 캐시하고,
같은 샘플 위치에서 믹싱한 뒤 단일 AudioTrack으로 출력한다. 배속은 믹싱 이후
한 번만 적용하며 반복 경계도 네이티브 스레드에서 처리한다. JS의 `audio/StemPlayer.ts`는
이 엔진을 기존 화면·워치 API에 연결하고 파형/햅틱 캐시를 유지한다. iOS/web은 기존
AudioContext 경로를 사용한다. 상세 구조·검증 범위는 `modules/stem-mixer/README.md`를 참고한다.
네이티브 엔진 변경으로 앱/EAS 런타임 버전은 0.1.1이며 새 APK 설치가 필요하다.

웹캠 녹화가 시작되면 그 take의 움직임 샘플·믹서 변경·재생 중 레이어 통계를 take ID별로 임시로 모은다. 그 take 영상이 저장돼야 세션과 영상의 `recordingAnalysis`에 반영하고 실패·취소 시 버린다. 영상은 서버가 변환한 **무음 MP4를 그대로** 저장하고(음악과 합치지 않음), 음악은 편집기와 내보내기에서 별도 오디오 레이어로 쓴다. 영상 시간 = `videoOffset` + (원곡 시간 − `start`) / `videoRate`. 저장한 take는 `placeRecordedTake`로 배치해 저장 완료 순서와 관계없이 가장 최근에 촬영한 take가 겹치는 구간을 갖는다. 폰/웹캠의 시작 통신 지연과 표본은 근사치이므로 프레임 단위 싱크가 아니다. 레이어 유효 신호 시간은 청취 여부에 대한 추정이지 사용자가 그 악기를 따라 춤췄다는 뜻이 아니다.

현재 프로젝트 타임라인에 배치된 영상의 `recordingAnalysis.samples` 중 각 클립의 원본 구간에 해당하는 값으로 부위별 평균 속도 비율을 계산해 8 색상에 전송한다. 저장한 새 영상은 겹치는 부분만 교체해 타임라인에 배치한다. 비교 가능한 부위 안에서의 상대 비율이며 관측되지 않은 부위는 중립으로 표시한다. 샘플은 약 1초 간격의 근사치이고, 예전 테이크에는 샘플을 소급 생성하지 않는다. 라이브 추적과 타임라인 사용량은 서로 다른 지표다.

## Choreography 편집기

`screens/ChoreographyEditorScreen.tsx`가 `features/editor/`를 조립한다(CapCut의 편집 기능만, 어두운 전체 화면, 탭바 숨김).

- `EditorPreview.tsx`: 재생헤드 아래 클립과 앞뒤 클립의 expo-video 플레이어를 띄워 두고 활성 레이어만 보인다. 정지·탐색 중에는 정확한 위치로 seek, 재생 중에는 음악(`StemPlayer`)을 기준으로 0.25초 이상 어긋날 때만 보정.
- `TimelineEditor.tsx`: 가운데 고정 재생헤드. PanResponder 하나로 탐색(관성)·핀치 확대·탭 선택·핸들 트림·길게 눌러 순서 변경을 처리한다. 클립 썸네일과 파형은 화면 단위 창으로만 다시 그린다.
- `VideoPicker.tsx`: 프로젝트 영상 3열 그리드, 선택 순서 번호, Add (n), 휴대폰에서 Import(`features/workspace/importVideo.ts`).
- `EditorSheets.tsx`: 집중 레이어, MP4 내보내기.
- 썸네일은 서버 JPEG 시트(`editor/filmstrip.ts`, `Motif.strip`). 영상 삭제 시 `deleteVideoMedia`로 함께 지운다.
- 순수 계산은 `editor/timeline.ts`, `editor/timelineView.ts`에 두고 `scripts/test-timeline-editor.cjs`로 확인한다.

믹서·웹캠·워치 패널은 탭 변경 시 필요한 연결을 유지하도록 기존 mount 수명을 보존한다. `app/device.tsx`는 이전 딥링크를 위한 호환 라우트라서 유지한다.

## 확인

`npm run typecheck`, `npm run lint`를 기본으로 실행한다. 관련 동작 변경 시 `package.json`의 `test:audio`, `test:layer-cache`, `test:media`, `test:haptics`, `test:watch-mixer`, `test:upload`, `test:library`, `test:motion`, `test:tracking`을 사용한다. 기기에서의 오디오·웹캠·워치 통신은 별도 실기기 확인이 필요하다.

## Analysis dashboard

`AnalysisScreen`은 `features/analysis/`의 Body·Music·Movements 카드만 조립한다. 데이터 선택과 표현용 집계는 `overview.ts`, Figma 원본 SVG는 `assets/figma/analysis/`, 반응형 그림과 차트는 각 컴포넌트에 둔다. 음악 도넛은 고정 이미지가 아니라 실제 레이어별 청취 시간으로 그린다. 측정하지 않는 Wave/Bounce를 다른 움직임 카운터에서 임의로 추정하지 않는다.

기존 기간별·세션별·공간별·레이어 상세 분석은 `AnalysisDetailScreen`으로 옮겼으며 카드 화살표 및 상단 메뉴에서 접근한다. 공통 추적·음악 분석 코드와 데이터 저장 형식은 유지한다. 표시 집계는 `npm run test:analysis`로 확인한다.

`src/app/_layout.tsx`는 Expo Router가 찾는 진입점이다. 한 줄 재내보내기는 필요한 연결이며 제거하지 않는다. 실제 진입점 `index.ts`가 Expo Router를 불러오므로 사용되지 않던 루트 `App.tsx` 호환 파일은 제거했다.
