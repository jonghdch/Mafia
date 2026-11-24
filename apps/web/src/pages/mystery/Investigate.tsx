import { SEARCH_TEXT_MAX, type MysteryFrame } from "@mafia/engine";
import { ChevronLeft, ChevronRight, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { CardTarget } from "../../components/PlayerCardDialog";
import { MansionMap, RoomArt } from "../../components/MansionMap";
import ui from "../../components/ui.module.css";
import { useVoice, useVoiceChatSnapshot } from "../../components/VoiceLink";
import { useRoom } from "../../lib/RoomContext";
import { CameraBar, CameraFrame, DEFAULT_FRAME, ShotFly, useSpaceShutter } from "./Camera";
import { CHAT_MAX } from "./Chat";
import cam from "./Evidence.module.css";
import styles from "./Investigate.module.css";
import { toPlace, type Named } from "./mysteryHelpers";
import { useImageAspect, usePano } from "./Pano";
import { VoiceJoin } from "./VoiceJoin";
import { Level, MyFolder, SceneHud, useSpeaking } from "./SceneHud";

/**
 * MM_PLAY_01 조사 (사용자 2026-11-25 "1라운드 조사도 피그마 적용이 안됐는데?").
 * 장소 고르기 = 피그마 482:6553: 러그 위 저택 평면도, 장소를 누르면 아래 고른 장소 카드(방 그림·[○○로 가기]).
 * 장소에서 = 피그마 350:1702: 화면 가득 그 방 그림, 왼쪽 위 장소 이름, 왼쪽 아래 함께 있는 사람 카드,
 * 가운데 아래 조사 활동(마지막 행동과 결과·입력), 오른쪽 장소 채팅(같은 장소 사람에게만), 아래 [다른 장소로] [토론하기],
 * 위 가운데 음성 막대 옆 카메라 바. 조사 중에는 장소를 자유롭게 옮기고(2026-11-19) 행동 횟수 제한 없음
 */
export function Investigate({ v, spectator, browsing, setBrowsing, onRules, onCase, onCard, caseOpen = false }: {
  v: Named;
  spectator: boolean;
  /** [다른 장소로]로 지도를 다시 연 상태 (화면이 갖는다) */
  browsing: boolean;
  setBrowsing: (b: boolean) => void;
  onRules(): void;
  onCase(): void;
  onCard(t: CardTarget): void;
  /** 사건 파일이 펼쳐져 있으면 닫힌 파일철을 치운다 (피그마 609:6481) */
  caseOpen?: boolean;
}) {
  const { actions } = useRoom();
  const you = v.you;
  const here = you?.move ? v.story.map.locations.find((l) => l.id === you.move) : undefined;
  const showMap = !here || browsing;
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [v.round, you?.move]);
  // 카메라: 켜면 장소 채팅을 숨긴다 (사용자 2026-11-24). 장소를 옮기거나 단계가 바뀌면 끈다
  const [camera, setCamera] = useState(false);
  useEffect(() => setCamera(false), [v.round, you?.move, browsing]);
  // 사진 찍기 (사용자 2026-11-24): 찍을 영역을 끌어 맞추고 스페이스 바(또는 셔터)로 찍는다. 찍은 뒤에도 켜진 채
  const [frame, setFrame] = useState<MysteryFrame>(DEFAULT_FRAME);
  const [shots, setShots] = useState<{ n: number; frame: MysteryFrame }[]>([]);
  // 방 그림 둘러보기: 끌어서 좌우로, 더블클릭 확대 (사용자 2026-11-25). 방 그림이 있는 장소만 (평면도 잘라 보기는 그대로)
  const roomBox = useRef<HTMLElement>(null);
  const roomImage = here?.image;
  const aspect = useImageAspect(roomImage);
  const pano = usePano(roomBox, roomImage ? aspect : null, here?.id ?? "");
  const canShoot = camera && !showMap && !spectator && !!you;
  const shoot = useCallback(() => {
    if (!canShoot) return;
    // 방 그림이 있으면 사진 전체 기준 영역으로 바꿔 보낸다 (지금 보이는 곳 그대로 찍히게)
    const shot = pano.ready ? pano.toImage(frame) : frame;
    actions.photo(shot);
    setShots((s) => [...s, { n: (s.at(-1)?.n ?? 0) + 1, frame: shot }]);
  }, [canShoot, actions, frame, pano]);
  useSpaceShutter(canShoot, shoot);
  const doneShot = useCallback((n: number) => setShots((s) => s.filter((x) => x.n !== n)), []);

  const people = here ? v.players.filter((p) => p.id === v.viewerId || you!.here.includes(p.id)) : v.players;
  const phaseLabel = `${v.round}라운드 조사`;
  const hud = (
    <SceneHud
      v={v}
      phaseLabel={phaseLabel}
      spectator={spectator}
      onRules={onRules}
      voiceLabel={here && !browsing ? `${here.name} · ${people.length}명` : "장소 고르는 중"}
      voiceIdle={!here ? "장소에 들어가면 그 방 사람과 이어져요" : undefined}
      heard={here && !browsing ? people : v.players.filter((p) => p.id === v.viewerId)}
      beside={!showMap && !spectator && you ? <CameraBar on={camera} onToggle={() => setCamera(!camera)} onShoot={shoot} /> : undefined}
      // 피그마 조사 프레임: 나가기는 아이콘 버튼, 화면 오른쪽에서 174px (hud-right x 1238)
      leaveRight={174}
    />
  );

  if (showMap) {
    const pick = picked ? v.story.map.locations.find((l) => l.id === picked) : undefined;
    return (
      <div className={styles.scene}>
        <div className={styles.rug} aria-hidden="true" />
        {hud}
        <p className={styles.mapHint} role="status">
          {spectator ? "참가자들이 장소를 골라 조사하는 중이에요." : "지도에서 조사할 장소를 눌러 고르세요"}
        </p>
        <div className={styles.map}>
          <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={picked} locked={spectator} onPick={setPicked} />
        </div>
        {!spectator && (pick || browsing) && (
          <section className={styles.placeCard} aria-label="고른 장소">
            {pick ? (
              <>
                <div className={styles.thumb}>
                  <RoomArt mapImage={v.story.map.image} location={pick} />
                </div>
                <div className={styles.placeText}>
                  <h2 className={styles.placeName}>{pick.name}</h2>
                  <p className={styles.placeNote}>조사 중에 언제든 다른 장소로 옮길 수 있어요.</p>
                </div>
              </>
            ) : (
              <p className={styles.placeNote}>옮길 장소를 고르거나, 있던 곳으로 돌아가세요.</p>
            )}
            <div className={styles.placeButtons}>
              {browsing && (
                <button type="button" className={ui.button} onClick={() => setBrowsing(false)}>
                  돌아가기
                </button>
              )}
              {pick && pick.id !== you?.move && (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => actions.move(pick.id)}>
                  {toPlace(pick.name)} 가기
                </button>
              )}
            </div>
          </section>
        )}
        {!caseOpen && <MyFolder v={v} onCase={onCase} />}
        {!spectator && <VoiceJoin />}
      </div>
    );
  }

  return (
    <div className={styles.scene} data-camera={camera || undefined}>
      {/* 방 그림: 화면 위 811/900 (피그마 room-image). 카메라 영역·찍은 사진 비율이 이 틀 기준 */}
      <figure
        ref={roomBox}
        className={styles.room}
        data-pano={pano.ready || undefined}
        data-dragging={pano.dragging || undefined}
        aria-label={`${here!.name} 모습`}
        title={pano.ready ? "끌어서 둘러보기 · 더블클릭 확대" : undefined}
        onPointerDown={pano.onPointerDown}
        onDoubleClick={pano.onDoubleClick}
      >
        {pano.ready ? (
          <img className={styles.pano} src={roomImage} alt="" draggable={false} style={pano.imgStyle} data-glide={pano.glide || undefined} />
        ) : (
          <RoomArt mapImage={v.story.map.image} location={here!} />
        )}
        {camera && <CameraFrame frame={frame} onChange={setFrame} />}
        {/* 사진 찍기 안내: 찍을 영역 바로 아래 가운데 (피그마 hint · 사진 찍기, 영역 아래 12px) */}
        {camera && (
          <p className={styles.camHint} role="status" style={{ left: `${frame.x + frame.w / 2}%`, top: `calc(${frame.y + frame.h}% + 12px)` }}>
            끌어서 찍을 곳을 맞추고 [스페이스 바]를 누르세요
          </p>
        )}
        {shots.map((s) => (
          <span key={s.n} className={cam.flash} aria-hidden="true" />
        ))}
      </figure>
      <div className={styles.scrim} aria-hidden="true" />
      {shots.map((s) => (
        <ShotFly key={s.n} v={v} frame={s.frame} locationId={here!.id} round={v.round} onDone={() => doneShot(s.n)} />
      ))}
      {hud}
      {!camera && (
        <div className={styles.placeTitle}>
          <h2 className={styles.roomName}>{here!.name}</h2>
        </div>
      )}
      {!camera && <PlaceChat v={v} placeId={here!.id} placeName={here!.name} canSend={!spectator} />}
      <HerePeople v={v} people={people} onCard={onCard} />
      {you && <SearchBox v={v} onLeave={() => setBrowsing(true)} />}
      {!caseOpen && <MyFolder v={v} onCase={onCase} />}
    </div>
  );
}

/** 왼쪽 아래: 이 장소에 함께 있는 사람 카드 (나 먼저). 말하는 사람은 붉은 테두리와 소리 막대 */
function HerePeople({ v, people, onCard }: { v: Named; people: Named["players"]; onCard(t: CardTarget): void }) {
  const speaking = useSpeaking(v);
  const ordered = [...people].sort((a, b) => Number(b.id === v.viewerId) - Number(a.id === v.viewerId));
  return (
    <ul className={styles.here} aria-label="이 장소에 있는 사람">
      {ordered.map((p) => {
        const mine = p.id === v.viewerId;
        const on = speaking.has(p.id);
        return (
          <li key={p.id} className={styles.portrait}>
            <button
              type="button"
              className={styles.pcard}
              data-on={on || undefined}
              aria-label={`${p.name} 프로필 카드`}
              onClick={() => onCard({ id: p.id, name: p.name, photo: p.photo || null, isAI: p.isAI, mine })}
            >
              <span className={styles.pShade} />
              <span className={styles.pLanyard} />
              <span className={styles.pInitial}>{p.name.slice(0, 1)}</span>
              <span className={styles.pCaption}>
                <span className={styles.pName}>{p.name}</span>
                <span className={styles.pRole}>{p.role.name}</span>
              </span>
              <span className={styles.pTexture} />
            </button>
            <span className={styles.portraitName}>
              {p.role.name}
              {mine ? " · 나" : ""}
              {on && <Level />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 오른쪽: 장소 채팅 (같은 장소 사람에게만, 사용자 2026-10-23). 이번 라운드 이 장소의 말과 사회자 줄.
 * 오른쪽 화살표로 접으면 가장자리 탭만 남는다 (피그마 collapse-btn)
 */
function PlaceChat({ v, placeId, placeName, canSend }: { v: Named; placeId: string; placeName: string; canSend: boolean }) {
  const { state, actions } = useRoom();
  const { chat } = useVoice();
  const speech = useVoiceChatSnapshot(chat);
  const [text, setText] = useState("");
  const [folded, setFolded] = useState(false);
  const speaking = useSpeaking(v);
  // 접은 동안 새로 온 줄 수 (피그마 접힘 탭의 빨간 숫자). 펼치면 0
  const [seenAt, setSeenAt] = useState(0);
  // 이번 라운드 전에 오간 말의 수: 그 뒤의 사회자 줄만 이 장소 줄로 본다
  const before = v.messages.filter((m) => m.round < v.round).length;
  const lines: { key: string; narr: boolean; who?: string; mine?: boolean; text: string }[] = [];
  const narr = [...state.narration].filter((n) => n.at >= before).sort((a, b) => a.at - b.at || a.id - b.id);
  v.messages.forEach((m, i) => {
    while (narr.length && narr[0]!.at <= i) {
      const n = narr.shift()!;
      lines.push({ key: `n${n.id}`, narr: true, text: n.text });
    }
    if (m.round !== v.round || m.locationId !== placeId) return;
    const p = v.players.find((x) => x.id === m.playerId);
    const mine = m.playerId === v.viewerId;
    lines.push({ key: `m${i}`, narr: false, who: p ? `${p.name} · ${mine ? "나" : p.role.name}` : "", mine, text: m.text });
  });
  for (const n of narr) lines.push({ key: `n${n.id}`, narr: true, text: n.text });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (chat) chat.send(t);
    else actions.speak(t);
    setText("");
  };
  if (folded) {
    const unread = Math.max(0, lines.length - seenAt);
    const talking = speaking.size > 0 && [...speaking].some((id) => id !== v.viewerId);
    // 말풍선 접음 = 피그마 350:2367 "장소 채팅 (접힘 · 오른쪽 탭)" 42px: 펼치기 · 소리 · 장소 이름 · (말하는 중 막대) · 새 줄 수
    return (
      <button type="button" className={styles.chatTab} aria-label={`${placeName} 채팅 펼치기`} onClick={() => setFolded(false)}>
        <span className={styles.chatTabOpen} aria-hidden="true">
          <ChevronLeft size={14} />
        </span>
        <Volume2 size={16} aria-hidden="true" />
        <span className={styles.chatTabName}>{placeName}채팅</span>
        {talking && <Level />}
        {unread > 0 && (
          <span className={styles.chatTabCount} aria-label={`새 줄 ${unread}개`}>
            {unread}
          </span>
        )}
      </button>
    );
  }
  return (
    <section className={styles.chat} aria-label="대화">
      <div className={styles.chatHead}>
        <span className={styles.chatTitle}>{placeName} 채팅</span>
        <span className={styles.chatNote}>같은 장소 사람에게만 들려요</span>
        <button
          type="button"
          className={styles.chatFold}
          aria-label="채팅 접기"
          onClick={() => {
            setSeenAt(lines.length);
            setFolded(true);
          }}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      <ul className={styles.chatList} aria-live="polite">
        {lines.map((l) =>
          l.narr ? (
            <li key={l.key} className={styles.narr}>
              <span className={styles.narrTag}>사회자</span> {l.text}
            </li>
          ) : (
            <li key={l.key} className={styles.line} data-me={l.mine || undefined}>
              <span className={styles.lineMeta}>
                <span className={styles.lineWho}>{l.who}</span>
                {chat && <span className={styles.lineState}>받아씀</span>}
              </span>
              <span className={styles.lineText}>{l.text}</span>
            </li>
          ),
        )}
      </ul>
      {canSend && (
        <form className={styles.chatForm} onSubmit={submit}>
          <input
            className={styles.chatInput}
            aria-label="메시지"
            value={speech.interim || text}
            readOnly={!!speech.interim}
            maxLength={CHAT_MAX}
            autoComplete="off"
            placeholder={speech.status === "listening" ? "말하거나 입력해 보세요" : "채팅을 입력해보세요"}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className={`${ui.button} ${styles.send}`} disabled={!text.trim()}>
            보내기
          </button>
        </form>
      )}
    </section>
  );
}

/** 가운데 아래 조사 활동: 이번 라운드 마지막 행동과 결과, 입력 칸 → [실행하기] → AI 판정 (사용자 2026-10-23). 아래 [다른 장소로] [토론하기] */
function SearchBox({ v, onLeave }: { v: Named; onLeave: () => void }) {
  const { actions } = useRoom();
  const you = v.you!;
  const [text, setText] = useState("");
  const done = you.searches.filter((x) => x.round === v.round);
  const last = done.at(-1);
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || you.searching !== null) return;
    actions.search(t);
    setText("");
  };
  return (
    <>
      <section className={styles.search} aria-labelledby="mm-search">
        <h2 id="mm-search" className={styles.searchTitle}>조사 활동</h2>
        {you.searching !== null ? (
          // 판정 중 = 피그마 692:40: 행동 줄 아래에 흐린 "살펴보는 중…" 한 줄
          <div role="status">
            <p className={styles.act}>› {you.searching}</p>
            <p className={styles.thinking}>살펴보는 중…</p>
          </div>
        ) : last ? (
          <>
            <p className={styles.act}>› {last.text}</p>
            {last.narration && <p className={styles.result}>{last.narration}</p>}
            {/* 특별 단서 = 피그마 692:815: 결과 글 아래 단서 카드(종이 · 기본, 359:1414). 꼬리표 · 원문 · "N라운드 · 장소" */}
            {last.clue && (
              <div className={styles.found} role="note" aria-label="특별 단서">
                <span className={styles.foundTag}>특별 단서</span>
                <p className={styles.foundText}>{last.clue.text}</p>
                <p className={styles.foundMeta}>
                  {last.round}라운드 · {v.story.map.locations.find((l) => l.id === last.locationId)?.name ?? ""}
                </p>
              </div>
            )}
          </>
        ) : (
          <p className={styles.result}>이 장소에서 해 볼 행동을 적어 보세요. 횟수 제한은 없어요.</p>
        )}
        {/* 행동 횟수 제한 없음 (사용자 2026-11-19). [토론하기]를 누른 뒤에는 행동을 쓰지 않는다 */}
        {!ready && (
          <form className={styles.searchForm} onSubmit={submit}>
            <label className={styles.searchField}>
              <span className={styles.prompt} aria-hidden="true">›</span>
              <input
                className={styles.searchInput}
                aria-label="무엇을 할까요?"
                value={text}
                maxLength={SEARCH_TEXT_MAX}
                autoComplete="off"
                placeholder="무엇을 할까요? 예: 책장 뒤를 살펴본다"
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            {/* 피그마 350:1702·692:434: 빈 칸이어도 [실행하기]는 밝게, 흐린 것은 판정 중(692:40)뿐. 빈 칸 실행은 무시 */}
            <button type="submit" className={`${ui.button} ${ui.primary} ${styles.run}`} disabled={you.searching !== null}>
              실행하기
            </button>
          </form>
        )}
      </section>
      {/* [토론하기]: 이동한 뒤 언제든. 모두 누르면 시간 전에 토론으로 (사용자 2026-11-19). 판정을 기다리는 동안은 옮길 수 없다 */}
      <div className={styles.actions}>
        {ready ? (
          <>
            <span className={styles.waiting} role="status">다른 사람이 [토론하기]를 누르길 기다리는 중이에요…</span>
            <button type="button" className={`${ui.button} ${styles.small}`} onClick={actions.unready}>
              취소
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`${ui.button} ${styles.small}`} disabled={you.searching !== null} onClick={onLeave}>
              다른 장소로
            </button>
            <button type="button" className={`${ui.button} ${styles.small}`} onClick={actions.ready}>
              토론하기
            </button>
          </>
        )}
      </div>
    </>
  );
}
