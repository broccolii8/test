# Knowledge Pack Builder (ETL Web App)

> 토론/라운드/찬반 없이, 근거 기반 Knowledge Pack을 생성하는 ETL 중심 앱입니다.

## 스택 선택
- **선택: B) Next.js (fullstack) + TypeScript**
- 단일 저장소/런타임으로 API(SSE 포함)와 UI를 함께 구현 가능해서 MVP→UI 2단계 납품에 적합합니다.
- 배포/실행 단순성이 높고, 테스트/빌드 파이프라인을 빠르게 통합할 수 있습니다.

## 2단계 납품
1. **1차(MVP)**: 파이프라인(Stage A~E), API, 테스트(6개), README, 샘플 JSON
2. **2차(UI)**: 탭 UI, 필터/정렬, SSE 진행, Abort, Export(JSON/MD)

## 설치/실행
```bash
npm install
npm run dev
```
- 브라우저: `http://localhost:3000`

## 환경변수
```bash
OPENAI_API_KEY=...
TAVILY_API_KEY=...
```
- 키 누락 시 **데모 모드**로 자동 전환(고정 seed 샘플 데이터 사용)

## 입력/출력
입력: `topic`, `depth(quick|standard|deep)`, `max_sources`, `time_budget_sec`, `cost_budget_usd`, `language(ko|en)`
출력: Knowledge Pack(JSON Schema 준수) + 탭 UI 렌더 + Export(JSON/Markdown)

## depth별 동작
- `quick`: 기본 1회 수집/검증
- `standard`: 기본 파이프라인 수행
- `deep`: NEEDS_MORE가 있으면 followup_queries 기반 retriever 1회 추가

## 가드레일/Fail-soft
- 단계 실패 시 오류 기록 후 다음 단계 진행(Partial 반환, 0건 정상)
- 단계별 최대 1회 재시도(총 2회 시도)
- 호출/비용 상한 내장(`cost_budget_usd`, max call limit)
- rate limit/backoff는 1회만 허용하도록 stage retry 정책으로 제한
- citation span out-of-range는 clamp/null 처리

## SSE 이벤트 계약
- `stage_started` `{ stage }`
- `stage_progress` `{ stage, message, counts }`
- `stage_done` `{ stage, elapsed_ms }`
- `run_error` `{ stage, message }`
- `run_completed` `{ run_id, metrics }`

## 로그 포맷
각 stage 종료 시 다음을 logs에 저장:
- 입력 개수/출력 개수
- 소요시간(ms)
- OpenAI/Tavily 호출 수
- 실패/스킵 사유(reason)

## 테스트
```bash
npm test
```
포함된 6개 단위 테스트:
1. sources=0 정상 종료
2. span out-of-range 처리
3. label enum 검증
4. export JSON/MD 생성
5. Abort 시 중단
6. 비용/호출 상한 초과 시 중단

## 빌드
```bash
npm run build
```

## 샘플 출력
- `sample-knowledge-pack.json` 참고

## fail-soft가 동작하는 이유
각 stage를 독립 try+retry wrapper로 실행하고, 실패 시 `errors[]`/`logs[]`에 축적한 뒤 pipeline을 계속 진행하기 때문입니다.
