import { createMemoryReplayStore, setReplayStore } from '../src/replay/ReplayStore.js';

// 테스트가 실제 data/replays.sqlite 를 만들지 않게, 저장소를 주입하지 않은 경로도 메모리로 둔다
setReplayStore(createMemoryReplayStore());
