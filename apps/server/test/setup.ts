import { createMemoryReplayStore, setReplayStore } from '../src/replay/ReplayStore.js';
import { createMemoryAccountStore, setAccountStore } from '../src/auth/AccountStore.js';

// 테스트는 개발자 셸이나 CI에 OPENAI_API_KEY가 있어도 외부 API를 절대 호출하지 않는다.
process.env.OPENAI_DISABLED = '1';
delete process.env.OPENAI_API_KEY;

// 테스트가 실제 data/replays.sqlite 를 만들지 않게, 저장소를 주입하지 않은 경로도 메모리로 둔다
setReplayStore(createMemoryReplayStore());
setAccountStore(createMemoryAccountStore());
