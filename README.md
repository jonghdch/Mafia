# 머피아 (Mafia)

브라우저에서 친구들과 함께 즐기는 온라인 마피아 및 추리 게임입니다.  
플레이 인원이 부족할 경우 LLM 기반 AI 플레이어가 빈자리를 채워 능동적인 대화와 심리전을 펼치며, LLM 사회자가 테마에 맞춰 낮과 밤의 사건 결과를 흥미진진한 이야기로 들려줍니다.

인공지능실습 강의 프로젝트이자 경진대회 출품작입니다.

---

## 주요 모드

- **마피아 모드 (5~8인)**
  - **베이직**: 마피아 · 시민
  - **클래식**: 마피아 · 경찰 · 의사 · 시민
  - 결정론적 시드 난수(PRNG) 기반 규칙 엔진 및 플레이어 시점별 정보 은닉(View Filtering) 지원
- **머더 미스터리 모드**
  - 사람 플레이어 중심의 심층 단서 수색, 현장 조사 및 역할극 추리
- **준비 중**: 특수 규칙, 테마별 맵, 사건 일지 리플레이

---

## 프로젝트 구조

pnpm 워크스페이스 기반 모노레포 구조로 설계되어 있습니다.

```
.
├── packages/
│   └── engine/        # 게임 규칙 엔진 (TypeScript, 순수 함수, I/O 독립적)
└── apps/
    ├── server/        # 실시간 게임 서버 (Colyseus, Express, SQLite, OpenAI 연동)
    └── web/           # 웹 프론트엔드 (React 18, Vite, 다크 테마 디자인 시스템)
```

---

## 시작하기

### 요구 사항

- **Node.js**: v22.13 이상 (서버가 내장 `node:sqlite` 를 쓴다)
- **패키지 매니저**: pnpm (`corepack enable pnpm` 또는 v10 이상)

### 설치

```bash
pnpm install
```

### 테스트 및 검증

모든 작업은 테스트와 타입 검사를 통과해야 합니다.

```bash
# 전체 워크스페이스 단위 테스트 실행
pnpm test

# 전체 TypeScript 타입 검사
pnpm typecheck

# 특정 패키지만 테스트할 경우
pnpm --filter @mafia/engine test
pnpm --filter @mafia/web test
```

### 개발 서버 실행

```bash
# 웹 프론트엔드 실행 (기본 포트: 5173)
pnpm --filter @mafia/web dev

# 게임 서버 실행 (기본 포트: 2567)
pnpm --filter @mafia/server dev
```

---

## 환경 변수 설정

AI 플레이어 및 AI 사회자 기능을 사용하려면 루트 경로에 `.env` 파일이 필요합니다.

```bash
cp .env.example .env
```

복사한 `.env` 파일에 발급받은 `OPENAI_API_KEY`를 입력합니다.

> ⚠️ **보안 주의사항**: `.env` 파일에는 민감한 API 키가 포함되므로 절대로 Git 저장소에 커밋하지 않습니다.

---

## 저작권

Copyright (c) 2026 Jeong Hong Cho. All rights reserved.

이 저장소는 열람용으로 공개되어 있습니다. 저작권자의 허락 없이 코드를 복제·수정·배포하거나 다른 프로젝트에 사용할 수 없습니다.
