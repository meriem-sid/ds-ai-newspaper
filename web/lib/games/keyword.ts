import { seededRandom, shuffle } from "./rng";
import { ANSWERS, isAllowedWord } from "./words";

/**
 * Keyword: guess the day's 5-letter tech word in 6 tries. After each guess every letter is
 * marked "hit" (right letter, right spot), "near" (in the word, elsewhere) or "miss".
 */
export const WORD_LENGTH = 5;
export const MAX_GUESSES = 6;

export type Mark = "hit" | "near" | "miss";

// A fixed shuffle of the answers, walked one word per day: no repeats until the list runs out.
const ORDER = shuffle(ANSWERS, seededRandom("keyword:order:v1"));
const EPOCH = Date.UTC(2026, 0, 1);

export function dailyWord(date: string): string {
  const day = Math.floor((Date.parse(`${date}T00:00:00Z`) - EPOCH) / 86_400_000);
  return ORDER[((day % ORDER.length) + ORDER.length) % ORDER.length];
}

/** Marks for one guess. Repeated letters are only marked as often as the answer has them. */
export function markGuess(guess: string, answer: string): Mark[] {
  const marks: Mark[] = Array(WORD_LENGTH).fill("miss");
  const left: Record<string, number> = {};
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (guess[i] === answer[i]) marks[i] = "hit";
    else left[answer[i]] = (left[answer[i]] ?? 0) + 1;
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (marks[i] !== "hit" && left[guess[i]]) {
      marks[i] = "near";
      left[guess[i]]--;
    }
  }
  return marks;
}

/** Best mark seen so far for each letter (for the on-screen keyboard). */
export function letterMarks(guesses: string[], answer: string): Record<string, Mark> {
  const rank: Record<Mark, number> = { miss: 0, near: 1, hit: 2 };
  const out: Record<string, Mark> = {};
  for (const g of guesses) {
    markGuess(g, answer).forEach((m, i) => {
      const prev = out[g[i]];
      if (!prev || rank[m] > rank[prev]) out[g[i]] = m;
    });
  }
  return out;
}

/** Is this a legal, finished, winning list of guesses for the answer? (server-side check) */
export function isWinningRun(guesses: string[], answer: string): boolean {
  return (
    guesses.length >= 1 &&
    guesses.length <= MAX_GUESSES &&
    guesses.every((g) => g.length === WORD_LENGTH && isAllowedWord(g)) &&
    guesses[guesses.length - 1] === answer &&
    guesses.slice(0, -1).every((g) => g !== answer)
  );
}
