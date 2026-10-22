import { SEARCH_TEXT_MAX, SEARCH_TRIES, type MysteryView } from "@mafia/engine";
import { useEffect, useState, type FormEvent } from "react";
import { MansionMap, RoomView } from "../../components/MansionMap";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf, placeOf, toPlace } from "./mysteryHelpers";

export function Investigate({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  const { actions } = useRoom();
  const you = v.you;
  const moved = !!you?.move;
  // 가면 라운드 끝까지 못 옮기니 한 번 더 묻는다 (사용자 2026-10-23 "그 장소가면 턴 끝나기 전까지 못옮김")
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [v.round]);
  const here = moved ? v.story.map.locations.find((l) => l.id === you!.move) : undefined;
  return (
    <>
      {/* 간 뒤에는 지도를 거두고 그 방 그림만 (사용자 2026-10-23 "지도 사라지고 그 장소 이미지") */}
      {here && <RoomView mapImage={v.story.map.image} location={here} />}
      <p className={ui.hint} role="status">
        {spectator
          ? "참가자들이 장소를 골라 조사하는 중이에요."
          : moved
            ? `${placeOf(v, you!.move)}에 있어요. ${you!.here.length ? `함께 있는 사람: ${you!.here.map((id) => nameOf(v, id)).join(", ")}` : "아직 아무도 없어요."}`
            : "조사할 장소를 하나 고르세요. 가면 이번 라운드가 끝날 때까지 옮길 수 없어요."}
      </p>
      {!here && (
        <MansionMap
          image={v.story.map.image}
          locations={v.story.map.locations}
          selected={picked}
          locked={spectator}
          onPick={setPicked}
        />
      )}
      {!spectator && !moved && picked && (
        <div className={styles.readyRow}>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => actions.move(picked)}>
            {toPlace(placeOf(v, picked))} 가기
          </button>
        </div>
      )}
      {you && moved && <SearchBox v={v} />}
      {/* 범인 쪽만: 이동한 곳의 단서 하나를 숨길 수 있다 (사용자 2026-10-20 "단서 숨기기").
          머피아면 숨기기 대신 살인도 고를 수 있다 (사용자 2026-10-20 "라운드마다 가능") */}
      {you && (you.culprit || you.accomplice) && moved && !you.hideDecided && (
        <section className={styles.hide} aria-labelledby="mm-hide">
          <h2 id="mm-hide" className={styles.h2}>{v.murder ? "이번 라운드 행동" : "흔적 지우기"}</h2>
          <p className={ui.hint}>
            {v.murder ? "단서 하나를 숨기거나, 살인을 시도하거나, 아무것도 하지 않을 수 있어요. 하나만 고를 수 있어요. " : ""}
            {you.hideOptions.length > 0
              ? "이곳에서 찾을 수 있는 단서예요. 하나를 숨기면 엔딩 전까지 아무도 찾지 못해요."
              : "이곳에는 숨길 단서가 없어요."}
          </p>
          <ul className={styles.hideList}>
            {you.hideOptions.map((c) => (
              <li key={c.id}>
                <span>{c.text}</span>
                <button type="button" className={ui.button} aria-label={`${c.text} 숨기기`} onClick={() => actions.hide(c.id)}>
                  숨기기
                </button>
              </li>
            ))}
          </ul>
          {v.murder && you.canKill && (
            <div className={styles.killRow}>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.kill}>살인 시도</button>
              <span className={ui.hint}>이곳에 나 말고 딱 한 사람만 있으면 성공해요.</span>
            </div>
          )}
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => actions.hide(null)}>
            {v.murder ? "아무것도 안 함" : "숨기지 않기"}
          </button>
        </section>
      )}
      {you?.killing && <p className={ui.hint} role="status">이번 라운드에 살인을 시도해요. 조사가 끝나면 결과가 나와요.</p>}
    </>
  );
}

/** 이 장소에서 할 행동을 글로 쓰고 [실행하기] → AI 판정. 결과는 장면 묘사 + 찾은 단서 원문 (사용자 2026-10-23) */
function SearchBox({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const you = v.you!;
  const [text, setText] = useState("");
  const total = SEARCH_TRIES[v.difficulty];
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
        <span className={ui.hint}>남은 행동 {you.triesLeft}/{total}</span>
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
      {you.triesLeft === 0 && you.searching === null ? (
        <p className={ui.hint}>이번 라운드 행동을 다 썼어요. 같은 장소 사람과 이야기하며 기다려요.</p>
      ) : (
        you.triesLeft > 0 &&
        !ready && (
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
        )
      )}
      {/* 조사 마치기: 이동한 뒤 언제든. 모두 마치면 시간 전에 토론으로 (사용자 2026-10-23 "세번째 행동하면 결과 확인하기도 전에 꺼지는데") */}
      <div className={styles.finishRow}>
        {ready ? (
          <>
            <span className={ui.hint} role="status">조사를 마쳤어요. 다른 사람을 기다리는 중이에요…</span>
            <button type="button" className={ui.button} onClick={actions.unready}>
              취소
            </button>
          </>
        ) : (
          <button type="button" className={`${ui.button} ${you.triesLeft === 0 ? ui.primary : ""}`} onClick={actions.ready}>
            조사 마치기
          </button>
        )}
      </div>
    </section>
  );
}
