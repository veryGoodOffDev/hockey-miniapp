import { gameEndSql } from "./gameDuration.js";

export async function getPreviousMatchAward(q, gameId) {
  const result = await q(
    `
    WITH previous_games AS (
      SELECT earlier.*, ROW_NUMBER() OVER (ORDER BY earlier.starts_at DESC, earlier.id DESC) AS rank
      FROM games earlier
      JOIN games current_game ON current_game.id=$1
      WHERE current_game.status <> 'cancelled' AND earlier.status <> 'cancelled'
        AND (earlier.starts_at, earlier.id) < (current_game.starts_at, current_game.id)
    )
    SELECT previous.id AS game_id, previous.starts_at,
      previous.best_player_tg_id AS tg_id,
      (previous.rank > 1 OR (
        current_game.best_player_tg_id IS NULL AND ${gameEndSql("current_game")} <= NOW()
      )) AS next_player_not_selected,
      COALESCE(NULLIF(BTRIM(winner.display_name), ''),
        NULLIF(BTRIM(winner.first_name), ''),
        CASE WHEN BTRIM(winner.username) <> '' THEN '@' || BTRIM(winner.username) END,
        previous.best_player_tg_id::text) AS name
    FROM previous_games previous
    JOIN games current_game ON current_game.id=$1
    LEFT JOIN players winner ON winner.tg_id=previous.best_player_tg_id
    WHERE previous.best_player_tg_id IS NOT NULL
      AND ${gameEndSql("previous")} <= NOW()
      AND (previous.rank = 1 OR current_game.best_player_tg_id IS NULL)
    ORDER BY previous.rank
    LIMIT 1
  `,
    [gameId],
  );
  return result.rows[0] || null;
}
