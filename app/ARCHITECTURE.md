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
- `features/session/useSessionRecording.ts`: 녹화 준비 → 녹화 → 전송 → 검토, 임시 영상 저장·폐기, take 집계 확정
- `features/session/LayerMixer.tsx`: 레이어·마스터 볼륨
- `features/session/SessionMixerControls.tsx`: Webcam 탭의 간단한 믹서
- `features/session/DisplaySuggestion.tsx`: 서버 개입 제안과 근거 펼치기
- `features/session/SessionIdeas.tsx`: 기존 수동 아이디어·선호 축 UI
- `features/tracking/WebcamControls.tsx`: 연결된 웹캠 녹화 버튼과 디스플레이 연결
- `features/watch/`: 워치 믹서·햅틱 연결

믹서·웹캠·워치 패널은 탭 변경 시 필요한 연결을 유지하도록 기존 mount 수명을 보존한다. `app/device.tsx`는 이전 딥링크를 위한 호환 라우트라서 유지한다.

## 확인

`npm run typecheck`, `npm run lint`를 기본으로 실행한다. 관련 동작 변경 시 `package.json`의 `test:audio`, `test:layer-cache`, `test:media`, `test:haptics`, `test:watch-mixer`, `test:upload`, `test:library`, `test:motion`, `test:tracking`을 사용한다. 기기에서의 오디오·웹캠·워치 통신은 별도 실기기 확인이 필요하다.

## Analysis dashboard

`AnalysisScreen`은 `features/analysis/`의 Body·Music·Movements 카드만 조립한다. 데이터 선택과 표현용 집계는 `overview.ts`, Figma 원본 SVG는 `assets/figma/analysis/`, 반응형 그림과 차트는 각 컴포넌트에 둔다. 음악 도넛은 고정 이미지가 아니라 실제 레이어별 청취 시간으로 그린다. 측정하지 않는 Wave/Bounce를 다른 움직임 카운터에서 임의로 추정하지 않는다.

기존 기간별·세션별·공간별·레이어 상세 분석은 `AnalysisDetailScreen`으로 옮겼으며 카드 화살표 및 상단 메뉴에서 접근한다. 공통 추적·음악 분석 코드와 데이터 저장 형식은 유지한다. 표시 집계는 `npm run test:analysis`로 확인한다.

`src/app/_layout.tsx`는 Expo Router가 찾는 진입점이다. 한 줄 재내보내기는 필요한 연결이며 제거하지 않는다. 실제 진입점 `index.ts`가 Expo Router를 불러오므로 사용되지 않던 루트 `App.tsx` 호환 파일은 제거했다.
