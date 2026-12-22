"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GAMES } from "@/lib/games";
import { MAX_GUESSES, WORD_LENGTH, letterMarks, markGuess, type Mark } from "@/lib/games/keyword";
import { isAllowedWord } from "@/lib/games/words";
import Leaderboard from "./Leaderboard";
import { formatTime } from "./PuzzleGame";
import ScoreForm from "./ScoreForm";

/**
 * Keyword: the daily 5-letter word game. Progress (guesses, time) is saved in this browser.
 * Rendered client-only (see GameLoader), so reading localStorage on first render is safe.
 */
type Saved = { guesses: string[]; seconds: number; posted: boolean; paused: boolean };

const ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
const MARK_WORDS: Record<Mark, string> = { hit: "in the right spot", near: "in the word, elsewhere", miss: "not in the word" };

const storageKey = (date: string) => `puzzle:keyword:${date}`;

function loadSaved(date: string): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(storageKey(date)) ?? "null") as Saved | null;
    if (s && Array.isArray(s.guesses) && s.guesses.every((g) => typeof g === "string" && g.length === WORD_LENGTH)) {
      return { guesses: s.guesses.slice(0, MAX_GUESSES), seconds: Number(s.seconds) || 0, posted: Boolean(s.posted), paused: Boolean(s.paused) };
    }
  } catch {
    // storage blocked or corrupted: start fresh
  }
  return { guesses: [], seconds: 0, posted: false, paused: false };
}

export default function WordGame({ date }: { date: string }) {
  const def = GAMES.keyword;
  const answer = useMemo(() => def.daily(date).solution, [def, date]);
  const [state, setState] = useState<Saved>(() => loadSaved(date));
  const [current, setCurrent] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [shakeRow, setShakeRow] = useState(false);
  const [boardVersion, setBoardVersion] = useState(0);

  const won = state.guesses.includes(answer);
  const done = won || state.guesses.length >= MAX_GUESSES;
  const paused = state.paused && !done;
  const keys = useMemo(() => letterMarks(state.guesses, answer), [state.guesses, answer]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(date), JSON.stringify(state));
    } catch {
      // storage blocked: the game still works for this page view
    }
  }, [date, state]);

  // Timer: runs while playing and the tab is visible.
  const visibleRef = useRef(true);
  useEffect(() => {
    if (done || paused) return;
    const onVis = () => (visibleRef.current = document.visibilityState === "visible");
    onVis();
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => visibleRef.current && setState((s) => ({ ...s, seconds: s.seconds + 1 })), 1000);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [done, paused]);

  const flash = useCallback((text: string) => {
    setMessage(text);
    setShakeRow(true);
    setTimeout(() => setShakeRow(false), 400);
  }, []);

  const press = useCallback(
    (key: string) => {
      if (done || paused) return;
      setMessage(null);
      if (key === "ENTER") {
        if (current.length < WORD_LENGTH) return flash("Not enough letters");
        if (!isAllowedWord(current)) return flash("Not in the word list");
        if (state.guesses.includes(current)) return flash("Already tried that word");
        setState((s) => ({ ...s, guesses: [...s.guesses, current] }));
        setCurrent("");
      } else if (key === "BACK") {
        setCurrent((c) => c.slice(0, -1));
      } else if (/^[A-Z]$/.test(key)) {
        setCurrent((c) => (c.length < WORD_LENGTH ? c + key : c));
      }
    },
    [current, done, paused, flash, state.guesses],
  );

  // Physical keyboard (ignored while typing a nickname or with modifier keys held).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Enter") press("ENTER");
      else if (e.key === "Backspace") press("BACK");
      else if (/^[a-zA-Z]$/.test(e.key)) press(e.key.toUpperCase());
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const setPaused = (p: boolean) => setState((s) => ({ ...s, paused: p }));
  const last = state.guesses[state.guesses.length - 1];

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-label="Keyword board">
        <div className="mb-4 flex items-center justify-between font-sans text-[0.875rem]">
          <span className="flex items-center gap-3">
            <span className="tabular-nums text-muted" aria-live="off">
              ⏱ <span className="font-semibold text-ink">{formatTime(state.seconds)}</span>
            </span>
            {!done && (
              <button
                type="button"
                onClick={() => setPaused(!state.paused)}
                aria-pressed={state.paused}
                className="rounded-full border border-rule px-3 py-1 text-[0.8rem] font-medium text-muted transition-colors hover:border-rule-strong/60 hover:text-ink"
              >
                {state.paused ? "▶ Resume" : "❚❚ Pause"}
              </button>
            )}
          </span>
          <span className="text-muted">
            Guess {Math.min(state.guesses.length + (done ? 0 : 1), MAX_GUESSES)} of {MAX_GUESSES}
          </span>
        </div>

        {paused ? (
          <div className="mx-auto flex aspect-[5/6] w-full max-w-[21rem] flex-col items-center justify-center gap-4 rounded-md border-2 border-rule-strong bg-surface">
            <p className="font-headline text-[1.6rem] text-ink">Paused</p>
            <p className="font-sans text-[0.875rem] text-muted">The clock is stopped at {formatTime(state.seconds)}.</p>
            <button
              type="button"
              onClick={() => setPaused(false)}
              className="rounded-full bg-ink px-5 py-2 font-sans text-[0.9rem] font-medium text-paper transition-opacity hover:opacity-90"
            >
              ▶ Resume
            </button>
          </div>
        ) : (
          <>
            <div role="grid" aria-label="Guesses" className="mx-auto grid w-full max-w-[21rem] gap-1.5">
              {Array.from({ length: MAX_GUESSES }, (_, r) => {
                const guess = state.guesses[r];
                const typing = !guess && r === state.guesses.length && !done;
                const letters = guess ?? (typing ? current : "");
                const marks = guess ? markGuess(guess, answer) : null;
                return (
                  <div
                    key={r}
                    role="row"
                    aria-label={guess ? `${guess}: ${marks!.map((m, i) => `${guess[i]} ${MARK_WORDS[m]}`).join(", ")}` : undefined}
                    className={`grid grid-cols-5 gap-1.5 ${typing && shakeRow ? "animate-[kw-shake_0.35s]" : ""}`}
                  >
                    {Array.from({ length: WORD_LENGTH }, (_, i) => (
                      <Tile key={i} letter={letters[i] ?? ""} mark={marks?.[i]} active={typing && i < current.length} />
                    ))}
                  </div>
                );
              })}
            </div>

            <p role="status" aria-live="polite" className="mt-3 min-h-[1.5rem] text-center font-sans text-[0.875rem] text-accent">
              {message ??
                (last && !done ? (
                  <span className="sr-only">{`${last}: ${markGuess(last, answer).map((m, i) => `${last[i]} ${MARK_WORDS[m]}`).join(", ")}`}</span>
                ) : null)}
            </p>

            {!done && <Keyboard marks={keys} onKey={press} />}
          </>
        )}

        {done && (
          <div role="status" className="mt-6 rounded-lg border border-rule bg-callout px-5 py-4">
            {won ? (
              <>
                <p className="font-headline text-[1.3rem] text-ink">
                  {answer} in {state.guesses.length}/{MAX_GUESSES} · {formatTime(state.seconds)} 🎉
                </p>
                {state.posted ? (
                  <p className="mt-1 font-sans text-[0.875rem] text-muted">Your result is on today&apos;s leaderboard.</p>
                ) : (
                  <ScoreForm
                    game="keyword"
                    date={date}
                    solution={state.guesses.join(",")}
                    seconds={state.seconds}
                    minSeconds={def.minSeconds}
                    onPosted={() => {
                      setState((s) => ({ ...s, posted: true }));
                      setBoardVersion((v) => v + 1);
                    }}
                  />
                )}
              </>
            ) : (
              <>
                <p className="font-headline text-[1.3rem] text-ink">Today&apos;s word was {answer}.</p>
                <p className="mt-1 font-sans text-[0.875rem] text-muted">A new word arrives at 00:00 UTC.</p>
              </>
            )}
          </div>
        )}
      </section>

      <aside aria-label="Leaderboard and rules" className="space-y-10">
        <Leaderboard game="keyword" date={date} version={boardVersion} />
        <div>
          <h2 className="font-headline text-[1.2rem] text-ink">How to play</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[0.98rem] leading-relaxed text-text">
            {def.rules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <div className="mt-4 flex items-center gap-2 font-sans text-[0.8rem] text-muted" aria-hidden>
            <Tile letter="T" mark="hit" small /> right spot
            <Tile letter="O" mark="near" small /> elsewhere
            <Tile letter="K" mark="miss" small /> not in it
          </div>
          <p className="mt-3 font-sans text-[0.8rem] text-muted">
            Every answer is a word from data, AI, software or security. Ranked by guesses, then time. Progress is saved in this browser.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Tile({ letter, mark, active = false, small = false }: { letter: string; mark?: Mark; active?: boolean; small?: boolean }) {
  const look = !mark
    ? active
      ? "border-2 border-rule-strong text-ink"
      : "border-2 border-rule text-ink"
    : mark === "hit"
      ? "border-2 border-ink bg-ink text-paper"
      : mark === "near"
        ? "border-2 border-link bg-surface text-link"
        : "border-2 border-transparent bg-chip text-muted/70";
  return (
    <span
      className={`flex items-center justify-center rounded font-headline font-semibold uppercase ${
        small ? "h-6 w-6 text-[0.8rem]" : "aspect-square text-[clamp(1.4rem,7vw,2rem)]"
      } ${look}`}
    >
      {letter}
    </span>
  );
}

function Keyboard({ marks, onKey }: { marks: Record<string, Mark>; onKey: (k: string) => void }) {
  const look = (m?: Mark) =>
    m === "hit"
      ? "bg-ink text-paper"
      : m === "near"
        ? "bg-surface text-link ring-2 ring-inset ring-link"
        : m === "miss"
          ? "bg-chip/50 text-muted/50"
          : "bg-chip text-ink hover:bg-rule";
  const base = "flex h-12 items-center justify-center rounded font-sans text-[0.9rem] font-semibold transition-colors select-none";
  return (
    <div aria-label="Keyboard" className="mx-auto mt-2 grid max-w-[30rem] gap-1.5">
      {ROWS.map((row, r) => (
        <div key={row} className="flex justify-center gap-1.5">
          {r === 2 && (
            <button type="button" onClick={() => onKey("ENTER")} className={`${base} w-[3.6rem] bg-chip text-[0.72rem] text-ink hover:bg-rule`}>
              ENTER
            </button>
          )}
          {[...row].map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onKey(k)}
              aria-label={marks[k] ? `${k}, ${MARK_WORDS[marks[k]]}` : k}
              className={`${base} min-w-0 flex-1 basis-0 sm:max-w-[2.6rem] ${look(marks[k])}`}
            >
              {k}
            </button>
          ))}
          {r === 2 && (
            <button type="button" onClick={() => onKey("BACK")} aria-label="Delete letter" className={`${base} w-[3.6rem] bg-chip text-ink hover:bg-rule`}>
              ⌫
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
