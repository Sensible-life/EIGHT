# Native UI primitives

[shadcn/ui](https://ui.shadcn.com/docs)의 조합 방식을 [React Native Reusables](https://reactnativereusables.com)에 따라 React Native로 적용한다. 이 폴더의 코드는 앱에서 직접 소유하고 수정한다.

`button.tsx`, `card.tsx`, `text.tsx`의 API·텍스트 컨텍스트 구성은 RNR registry를 참고해 기존 `StyleSheet`와 테마에 적응했다. `input.tsx`, `tabs.tsx`, `icon.tsx`는 기존 앱 공통 UI를 정리한 컴포넌트다. RNR의 NativeWind 클래스나 Radix 웹 컴포넌트에 의존하지 않는다.

- [Upstream source](https://github.com/founded-labs/react-native-reusables)
- [Button registry](https://reactnativereusables.com/r/registry/button.json)
- [Card registry](https://reactnativereusables.com/r/registry/card.json)
- [Text registry](https://reactnativereusables.com/r/registry/text.json)
- MIT 라이선스: `REUSABLES-LICENSE`

`Button`은 children을 조합하는 기본 컴포넌트이며 `default`, `secondary`, `outline`, `ghost` variant를 제공한다. 제목·아이콘을 편하게 지정하려면 `../shared/ActionButton`을 사용한다.

`Card`는 기존 padding/gap을 유지한다. Header/Content/Footer는 필요한 경우에만 추가한다. `Text`는 버튼·카드의 스타일 컨텍스트를 전달받으며, 중첩 Text는 부모 텍스트의 글꼴을 상속한다.
