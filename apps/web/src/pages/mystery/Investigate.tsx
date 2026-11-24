import { SEARCH_TEXT_MAX, type MysteryFrame, type MysteryView } from "@mafia/engine";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MansionMap, RoomView } from "../../components/MansionMap";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { CameraBar, CameraFrame, DEFAULT_FRAME, ShotFly, useSpaceShutter } from "./Camera";
import cam from "./Evidence.module.css";
import { nameOf, placeOf, toPlace } from "./mysteryHelpers";

export function Investigate({
  v,
  spectator,
  browsing,
  setBrowsing,
  camera = false,
  setCamera = () => {},
}: {
  v: MysteryView;
  spectator: boolean;
  browsing: boolean;
  setBrowsing: (b: boolean) => void;
  /** 카메라를 켠 상태 (화면이 갖는다: 켜면 장소 대화를 숨긴다) */
  camera?: boolean;
  setCamera?: (on: boolean) => void;
}) {
  const { actions } = useRoom();
  const you = v.you;
  const moved = !!you?.move;
  // 조사 중에는 장소를 자유롭게 옮긴다 (사용자 2026-11-19). [다른 장소로]를 누르면 지도를 다시 연다(browsing, 화면이 갖는다)
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [v.round, you?.move]);
  const here = moved ? v.story.map.locations.find((l) => l.id === you!.move) : undefined;
  const showMap = !here || browsing;
  // 사진 찍기 (사용자 2026-11-24): 카메라를 켜면 찍을 영역을 끌어 맞추고 스페이스 바(또는 셔터)로 찍는다. 찍은 뒤에도 켜진 채
  const [frame, setFrame] = useState<MysteryFrame>(DEFAULT_FRAME);
  const [shots, setShots] = useState<{ n: number; frame: MysteryFrame }[]>([]);
  const canShoot = camera && !showMap && !spectator && !!you;
  const shoot = useCallback(() => {
    if (!canShoot) return;
    actions.photo(frame);
    setShots((s) => [...s, { n: (s.at(-1)?.n ?? 0) + 1, frame }]);
  }, [canShoot, actions, frame]);
  useSpaceShutter(canShoot, shoot);
  const doneShot = useCallback((n: number) => setShots((s) => s.filter((x) => x.n !== n)), []);
  return (
    <>
      {/* 카메라 바: 방 그림 위 오른쪽 (피그마는 머리줄 가운데. 머리줄은 다른 작업 구역이라 방 그림 위에 둠, Claude 판단) */}
      {!showMap && !spectator && you && (
        <div className={cam.roomTools}>
          <CameraBar on={camera} onToggle={() => setCamera(!camera)} onShoot={shoot} />
        </div>
      )}
      {/* 간 뒤에는 지도를 거두고 그 방 그림만 (사용자 2026-10-23 "지도 사라지고 그 장소 이미지"). 카메라를 켜면 장소 이름표를 숨긴다 */}
      {!showMap && (
        <RoomView mapImage={v.story.map.image} location={here!} hideName={camera}>
          {camera && <CameraFrame frame={frame} onChange={setFrame} />}
          {shots.map((s) => (
            <span key={s.n} className={cam.flash} aria-hidden="true" />
          ))}
        </RoomView>
      )}
      {shots.map((s) => (
        <ShotFly key={s.n} v={v} frame={s.frame} locationId={here?.id ?? ""} round={v.round} onDone={() => doneShot(s.n)} />
      ))}
      {camera && !showMap ? (
        <p className={cam.camHint} role="status">끌어서 찍을 곳을 맞추고 [스페이스 바]를 누르세요</p>
      ) : (
      <p className={ui.hint} role="status">
        {spectator
          ? "참가자들이 장소를 골라 조사하는 중이에요."
          : moved && !browsing
            ? `${placeOf(v, you!.move)}에 있어요. ${you!.here.length ? `함께 있는 사람: ${you!.here.map((id) => nameOf(v, id)).join(", ")}` : "아직 아무도 없어요."}`
            : "조사할 장소를 고르세요. 조사 시간에는 언제든 다른 장소로 옮길 수 있어요."}
      </p>
      )}
      {showMap && (
        <MansionMap
          image={v.story.map.image}
          locations={v.story.map.locations}
          selected={picked}
          locked={spectator}
          onPick={setPicked}
        />
      )}
      {!spectator && showMap && (picked || browsing) && (
        <div className={styles.readyRow}>
          {browsing && (
            <button type="button" className={ui.button} onClick={() => setBrowsing(false)}>
              돌아가기
            </button>
          )}
          {picked && picked !== you?.move && (
            <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => actions.move(picked)}>
              {toPlace(placeOf(v, picked))} 가기
            </button>
          )}
        </div>
      )}
      {you && moved && !browsing && <SearchBox v={v} onLeave={() => setBrowsing(true)} />}
    </>
  );
}

/** 이 장소에서 할 행동을 글로 쓰고 [실행하기] → AI 판정. 결과는 장면 묘사 + 찾은 단서 원문 (사용자 2026-10-23) */
function SearchBox({ v, onLeave }: { v: MysteryView; onLeave: () => void }) {
  const { actions } = useRoom();
  const you = v.you!;
  const [text, setText] = useState("");
  const done = you.searches.filter((x) => x.round === v.round);
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || you.searching !== null) return;
    actions.search(t);
    setText("");
  };
  return (
    <section className={styles.search} aria-labelledby="mm-search">
      <div className={styles.searchHead}>
        <h2 id="mm-search" className={styles.h2}>조사 행동</h2>
        {/* 판정을 기다리는 동안은 옮길 수 없다 */}
        <button type="button" className={`${ui.button} ${ui.ghost}`} disabled={you.searching !== null} onClick={onLeave}>
          다른 장소로
        </button>
      </div>
      {done.length > 0 && (
        <ol className={styles.results} aria-label="이번 라운드 행동">
          {done.map((x, i) => (
            <li key={i}>
              <p className={styles.act}>{x.text}</p>
              {x.narration && <p className={styles.scene}>{x.narration}</p>}
              {x.clue && (
                <div className={styles.foundCard}>
                  <p className={styles.clueLabel}>단서 발견</p>
                  <p>{x.clue.text}</p>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {you.searching !== null && (
        <p className={ui.hint} role="status">
          살펴보는 중… <span className={styles.act}>{you.searching}</span>
        </p>
      )}
      {/* 행동 횟수 제한 없음 (사용자 2026-11-19) */}
      {!ready && (
          <form className={styles.chatForm} onSubmit={submit}>
            <input
              className={ui.input}
              aria-label="무엇을 할까요?"
              value={text}
              maxLength={SEARCH_TEXT_MAX}
              autoComplete="off"
              placeholder="무엇을 할까요? 예: 책상 서랍을 열어 본다"
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!text.trim() || you.searching !== null}>
              실행하기
            </button>
          </form>
      )}
      {/* [토론하기]: 이동한 뒤 언제든. 모두 누르면 시간 전에 토론으로 (사용자 2026-11-19) */}
      <div className={styles.finishRow}>
        {ready ? (
          <>
            <span className={ui.hint} role="status">다른 사람이 [토론하기]를 누르길 기다리는 중이에요…</span>
            <button type="button" className={ui.button} onClick={actions.unready}>
              취소
            </button>
          </>
        ) : (
          <button type="button" className={ui.button} onClick={actions.ready}>
            토론하기
          </button>
        )}
      </div>
    </section>
  );
}
