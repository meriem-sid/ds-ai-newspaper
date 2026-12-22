import { NextResponse, type NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { isGameId } from "@/lib/games";
import { visitorHash } from "@/lib/games/server";

/** GET /api/games/leaderboard?game=sudoku&date=YYYY-MM-DD — top 20, plus the caller's own entry. */
export async function GET(request: NextRequest) {
  const game = request.nextUrl.searchParams.get("game") ?? "";
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!isGameId(game) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Unknown game or date." }, { status: 400 });
  }
  const db = sql();
  // Fewer guesses first (Keyword), then faster; the grid puzzles have no guess count.
  type Row = { rank: number; nickname: string; seconds: number; guesses: number | null };
  const top = await db<Row[]>`
    SELECT RANK() OVER (ORDER BY COALESCE(guesses, 0), seconds)::int AS rank, nickname, seconds, guesses
    FROM game_scores WHERE game = ${game} AND puzzle_date = ${date}
    ORDER BY COALESCE(guesses, 0), seconds, created_at LIMIT 20`;
  const mine = await db<Row[]>`
    SELECT (SELECT COUNT(*)::int + 1 FROM game_scores o
            WHERE o.game = s.game AND o.puzzle_date = s.puzzle_date
              AND (COALESCE(o.guesses, 0), o.seconds) < (COALESCE(s.guesses, 0), s.seconds)) AS rank,
           nickname, seconds, guesses
    FROM game_scores s WHERE game = ${game} AND puzzle_date = ${date} AND ip_hash = ${visitorHash(request)}`;
  const [{ total }] = await db<{ total: number }[]>`
    SELECT COUNT(*)::int AS total FROM game_scores WHERE game = ${game} AND puzzle_date = ${date}`;
  return NextResponse.json({ top, you: mine[0] ?? null, total }, { headers: { "Cache-Control": "no-store" } });
}
