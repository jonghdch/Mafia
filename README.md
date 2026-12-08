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

### 내 컴퓨터에서 실행하기

서버를 따로 빌리지 않고 내 컴퓨터에서 바로 열어 볼 수 있다. 게임 서버와 웹 화면을 터미널 두 개에서 하나씩 켠다.

**1. 준비 (처음 한 번)**

- Node.js 22.13 이상을 설치한다: https://nodejs.org (LTS 버전)
- 터미널에서 pnpm 을 켜고 코드를 받는다.

```bash
corepack enable pnpm
git clone https://github.com/jonghdch/Mafia.git
cd Mafia
pnpm install
```

**2. 게임 서버 켜기 (터미널 1)**

```bash
pnpm --filter @mafia/server dev
```

`mafia server listening on http://localhost:2567` 이 보이면 된다. 이 터미널은 켜 둔다.

**3. 웹 화면 켜기 (터미널 2)**

```bash
pnpm --filter @mafia/web dev
```

브라우저에서 http://localhost:5173 을 연다.

**4. 같은 와이파이의 친구와 하기**

웹 화면을 `--host` 로 켜면 같은 네트워크의 다른 기기에서 들어올 수 있다.

```bash
pnpm --filter @mafia/web dev --host
```

- 터미널에 나오는 `Network: http://192.168.x.x:5173` 주소를 친구에게 보낸다.
- 친구 기기는 같은 주소의 2567 포트로 게임 서버에 붙는다. 방화벽이 2567·5173 포트를 막고 있으면 허용한다.
- 음성 대화는 브라우저가 https 또는 localhost 에서만 마이크를 열어 줘서 친구 기기(http://192.168…)에서는 음성이 안 된다. 채팅은 된다.

**5. 혼자 시험하기**

- 마피아: 대기실의 [빈자리 채우기] → [AI 넣기] 로 AI 플레이어를 넣으면 혼자서도 한 판을 끝까지 할 수 있다.
- 머더 미스터리: 사람끼리만 하는 게임이라 AI 자리가 막혀 있다. 혼자 흐름을 시험할 때만 서버를 이렇게 켠다.

```bash
MYSTERY_AI=1 pnpm --filter @mafia/server dev
```

**6. 자주 막히는 곳**

| 증상 | 해결 |
|---|---|
| 서버가 켜지자마자 꺼짐 (`node:sqlite`) | Node.js 버전이 22.13보다 낮다. `node -v` 로 확인하고 새로 설치 |
| 방 목록이 안 뜸·"서버에 연결하지 못했어요" | 터미널 1의 게임 서버가 켜져 있는지 확인 |
| 2567 포트를 이미 쓰는 중 | 이전에 켠 서버를 끄거나 `PORT=2600 pnpm --filter @mafia/server dev` 로 다른 포트 (이때 웹은 `VITE_SERVER_URL=http://localhost:2600` 을 붙여 켠다) |
| AI 플레이어가 단순하게 말함 | OpenAI 키가 없으면 임시 봇이 대신한다. 아래 "환경 변수 설정" 참고 |

계정·사건 일지·저장한 판은 `apps/server/data/replays.sqlite` 에 쌓인다. 처음부터 다시 하려면 서버를 끄고 이 파일을 지운다.

AWS 에 올리는 방법은 [deploy/README.md](deploy/README.md) 에 있다.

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
