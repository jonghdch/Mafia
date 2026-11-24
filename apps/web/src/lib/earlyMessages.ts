/** 서버가 방 메시지(`you`, `view` 등)를 보내는 종류. 받을 핸들러가 없으면 SDK 는 그 메시지를 버린다. */
const TYPES = ["you", "view", "mview", "error", "kicked", "inviteToken", "inviteSent", "mafiaChat", "deadChat", "privateChats", "replay", "closed", "mcast", "voicePeers", "rtcSignal"] as const;

type Sink = (type: string, payload: any) => void;
interface Buffer {
  queue: { type: string; payload: any }[];
  sink: Sink | null;
}

const buffers = new WeakMap<object, Buffer>();

/**
 * SDK 가 Room 을 넘겨주자마자(어떤 await 보다도 먼저) 부른다. 방 세션이 붙기 전에 오는
 * 메시지는 쌓아 두었다가 `drainMessages` 가 순서대로 넘긴다. 여러 번 불러도 한 번만 등록한다.
 */
export function bufferMessages(room: { onMessage(type: string, cb: (payload: any) => void): unknown }): void {
  if (buffers.has(room)) return;
  const buf: Buffer = { queue: [], sink: null };
  buffers.set(room, buf);
  for (const type of TYPES) {
    room.onMessage(type, (payload) => {
      if (buf.sink) buf.sink(type, payload);
      else buf.queue.push({ type, payload });
    });
  }
}

/** 쌓인 메시지를 먼저 넘기고, 이후 메시지는 바로 넘기도록 받는 쪽을 연결한다. */
export function drainMessages(room: object, sink: Sink): void {
  const buf = buffers.get(room);
  if (!buf) return;
  buf.sink = sink;
  for (const m of buf.queue.splice(0)) sink(m.type, m.payload);
}
