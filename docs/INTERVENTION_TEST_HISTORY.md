# AI intervention용 로컬 테스트 성향 데이터

실제 사용자 기록이 아닌 **합성(synthetic) 이력**이다. 서버의 `data/intervention-fixtures-v1/`에 저장한다. 실제 프로젝트·촬영 영상·타임라인·음악 분석·통계에는 병합하지 않는다. 동작 인식 모델의 정확도를 검증하는 영상 데이터셋이 아니라, **이력이 다른 사용자에게 어떤 추천 근거가 생기는지** 확인하는 테스트 입력이다.

## 생성된 규모

기본 생성 명령 기준 12가지 성향, 프로젝트 241개, 촬영 단위 기록 2,881개, 4카운트 구간 17,286개다. 일반 성향 10개에는 각각 프로젝트 24개 × 촬영 12회 × 4카운트 구간 6개가 있다. 기록 부족 성향은 프로젝트 1개 × 촬영 1회, 신규 사용자는 기록이 없다. 약 17MB이며 영상·음원·랜드마크는 포함하지 않는다.

| ID | 테스트하는 성향 |
| --- | --- |
| `arm_groove` | 팔 중심, 드럼·퍼커션 선호 |
| `footwork_bass` | 다리 중심, 베이스·드럼 선호 |
| `lyrical_flow` | 큰 뻗기·느린 흐름, 보컬·스트링 선호 |
| `piano_isolation` | 몸통·작은 동작, 피아노·베이스 선호 |
| `left_lead` | 왼쪽 중심, 기타·보컬 선호 |
| `right_lead` | 오른쪽 중심, 신스·드럼 선호 |
| `balanced_explorer` | 부위·레이어가 고르게 분포 |
| `low_grounded` | 낮은 높이·하체·몸통, 퍼커션·베이스 선호 |
| `changing_habits` | 과거 팔/드럼 중심에서 최근 다리/스트링 중심으로 변화 |
| `exposure_only` | 모든 레이어를 들었지만 집중 레이어 선호는 없음 |
| `sparse_history` | 이력이 너무 적어 추천 근거를 만들지 않음 |
| `cold_start` | 전체 이력이 없음 |

## 바로 테스트하기

1. 실행 중인 서버가 변경 코드를 읽도록 서버를 재시작한다. 기존 서버 터미널에서 Ctrl+C 후 `cd server && ./run.sh`.
2. 기존 웹 디스플레이 주소를 새로고침한다.
3. **Analysis inspector → Test history**를 연다.
4. **History profile**에서 성향을 선택하면 부위/레이어 집계와 원본 JSON을 확인할 수 있다.
5. **Current project context**의 `Live project`는 실제 타임라인 부위 사용도와 현재 곡에 존재하는 레이어 목록을 사용한다. 정보가 없으면 unknown으로 처리한다.
6. 두 개의 `Synthetic:` 시나리오는 현재 프로젝트를 팔/드럼 중심 또는 다리/보컬 중심이라고 가정한 **미리보기만** 제공한다. 실제 프로젝트 값은 바뀌지 않는다. 성향을 바꾸며 추천 후보·근거가 달라지는지 비교한다.
7. **Apply to this room**을 누르면 선택한 이력을 해당 연결 room의 에이전트 입력에 제공한다. 화면에 `TEST HISTORY` 배지가 표시된다. 디스플레이의 기존 제안 버튼은 현재 프로젝트에서 상대적으로 덜 썼지만 과거에는 자주 쓴 부위를 선택하는 데 이력을 활용하고, 근거에도 테스트 데이터임을 표시한다. 반복 동작 근거가 있으면 기존 반복 제안이 우선한다.
8. 끄려면 `Real history only / Off` 선택 후 **Apply to this room**. 서버 재시작 후에도 JSON 이력은 남지만 적용 상태는 초기화된다.

자동 개입 시점 조건은 바꾸지 않았다. 선택은 room 단위이며 다른 room의 사용자에게 적용되지 않는다. 선택을 바꾸면 이전 성향에 근거한 대기 제안은 취소한다.

**현재 한계:** 폰이 현재 프로젝트의 명시적 focus-layer 비중을 아직 보내지 않는다. 따라서 실제 프로젝트의 레이어 선호 추천은 미리보기에서 보류하며, 합성 시나리오에서만 레이어 후보를 확인할 수 있다. 재생 시간이나 상관관계를 명시적 선호로 대체하지 않는다. 전체 `historical_profile`은 Python `Observation`에 전달되어 이후 추천 생성기에서 활용할 수 있다. 테스트 데이터를 추가한 것만으로 최종 agentic 정책이나 학습 모델이 완성된 것은 아니다.

## 데이터 구조

```text
server/data/intervention-fixtures-v1/
  manifest.json                       # 성향 목록과 규모
  arm_groove/
    profile.json                      # 추천에 쓰는 사전 집계: 수십 KB
    project-000.json                   # 프로젝트별 촬영/4카운트 합성 관측
    ...
  ...
```

`profile.json`은 `schemaVersion`, `id`, `title`, `synthetic: true`, `source`, `notice`, `summary`를 가진다.

| 필드 | 의미 / 단위 |
| --- | --- |
| `summary.counts` | 프로젝트·촬영·4카운트 수, 관측 초 |
| `movement.bodyShares` | 좌우 팔·다리·몸통의 상대 활동 비중, 합계 약 1 |
| `movement.activitySeconds` | 각 구간의 활동 비중 × 구간 길이의 합계. 실제 신체가 움직인 시간을 직접 측정한 값은 아님 |
| `movement.upperShare` | 양팔 + 몸통의 활동 비중. 하체는 양다리 |
| `movement.kindsByPart` | 부위별 동작 라벨 분포. 활동량으로 가중 |
| `movement.distributions` | 크기·속도·질감·높이·방향 분포. 구간 시간으로 가중 |
| `movement.trend` | 초기/최근 프로젝트 1/3의 활동 분포와 차이 |
| `layers.*.observedSeconds` | 해당 레이어를 관찰한 구간의 총 길이 |
| `layers.*.audibleSeconds` | 해당 레이어에서 음향 신호가 있다고 가정한 시간 |
| `layers.*.focusSeconds` | 명시적으로 집중 레이어로 선택했고 동시에 신호가 있는 시간 |
| `layers.*.associatedSeconds` | 아래 상관 비교 조건을 통과했다고 가정한 시간 |
| `layers.*.associationPassRate` | 상관값 ≥ 0.55이고 시간 이동 대조값보다 ≥ 0.15 높은 구간 / 신호가 있는 구간 |
| `layers.*.byPartSeconds` | 위 조건을 통과한 구간의 부위 활동량 |
| `layers.*.support` | 집중 시간이 없으면 none, 30초 미만이면 sparse, 그 이상 supported. 확률/검증된 신뢰도가 아님 |
| `summary.projects` | 프로젝트 ID·합성 시각·부위 분포. 근거 추적용 |

모든 상관값과 대조값은 생성한 테스트 수치다. 실제 음악-움직임 모델의 성능이나 사용자의 의도를 입증하지 않는다. 레이어 시간은 동시 발생할 수 있으므로 레이어별 시간을 모두 더하면 전체 관측 시간보다 클 수 있다. 실제 테스트 영상 프레임은 포함하지 않으므로 이 이력으로 프레임 유사도 근거를 만들어서는 안 된다.

## 추가로 쌓기

```bash
cd server
.venv/bin/python -m app.personalization.seed
# 일반 성향별 프로젝트를 24개에서 48개로 늘린다.
.venv/bin/python -m app.personalization.seed --projects 48 --takes 12
```

동일 명령을 재실행하면 기존 프로젝트는 중복 생성하거나 덮어쓰지 않고 집계만 갱신한다. `--projects`는 목표 총 프로젝트 수다. 이전보다 작은 값을 입력해도 기존 이력은 삭제하지 않는다. `--takes`는 새로 만드는 프로젝트에만 적용된다. 생성 규칙은 ID/프로젝트 번호에 고정된 seed를 사용하므로 재현 가능하다.

전체 집계는 읽기 전에 만들어 두며 웹캠 프레임마다 17,286개 구간을 재계산하지 않는다. 서버는 파일 수정 시각별로 요약을 캐싱한다. 생성 데이터는 기존 `server/data/` 제외 규칙에 따라 Git에 올라가지 않으며 생성 코드와 테스트만 관리한다.

## 연결 위치 및 검증

- `server/app/personalization/seed.py`: 생성과 추가 축적
- `server/app/personalization/history.py`: 시간 가중 집계, 현재 프로젝트 제외 옵션, 진단 후보 순위
- `server/app/personalization/routes.py`: 목록·프로필 조회, room 적용, 후보 미리보기
- `server/app/display/observations.py`: 선택된 이력을 `Observation.historical_profile`에 전달
- `server/app/display/interventions.py`: 버튼 제안에 전체 성향과 현재 프로젝트 차이 및 synthetic 근거 추가
- `server/app/static/display/personas.js`: Inspector 패널
- `server/tests/test_personalization_fixtures.py`: 중복 방지·추가 축적·불충분 데이터 보류·레이어 의미 구분·선택 격리·입력 검증

```bash
cd server
.venv/bin/python -m unittest tests.test_personalization_fixtures tests.test_manual_intervention tests.test_display_agent tests.test_display_diagnostics
```
