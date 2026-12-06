const OPEN_APP = "Открыть мини-приложение для отметок:";

export function formatGameReminder({ when, location, players }) {
  const clean = (value) => String(value).replace(/\s+/gu, " ").trim();
  const header = `🏒 Напоминание: отметься на игру!\n\n📅 ${when}\n📍 ${clean(location || "—").slice(0, 500)}\n\nУже отметились: ${players.length}`;
  const lines = players.map(({ name, position }) =>
    `${clean(name).slice(0, 100)} · ${["G", "D", "F"].includes(position) ? position : "F"}`);
  let roster = "";
  for (const [index, line] of lines.entries()) {
    if (header.length + roster.length + line.length + OPEN_APP.length + 40 > 4096) {
      roster += `\n… ещё ${lines.length - index}`;
      break;
    }
    roster += `\n${line}`;
  }
  return `${header}${roster}\n\n${OPEN_APP}`;
}

export async function loadReminderPlayers(q, gameId) {
  const { rows } = await q(
    `SELECT COALESCE(NULLIF(BTRIM(p.display_name), ''),
                     NULLIF(BTRIM(p.first_name), ''),
                     NULLIF(BTRIM(p.username), ''), p.tg_id::text) AS name,
            COALESCE(r.pos_override, p.position) AS position
     FROM rsvps r JOIN players p ON p.tg_id=r.tg_id
     WHERE r.game_id=$1 AND r.status='yes' AND p.disabled=FALSE
     ORDER BY CASE COALESCE(r.pos_override, p.position)
                WHEN 'G' THEN 1 WHEN 'D' THEN 2 ELSE 3 END, name, p.tg_id`,
    [gameId],
  );
  return rows;
}

export async function syncGameReminders(gameId, {
  withTransaction, telegram, formatWhen, isMissing, errorText,
}) {
  await withTransaction(async (tx) => {
    await tx("SELECT pg_advisory_xact_lock(777002, $1::integer)", [gameId]);
    const { rows } = await tx(
      `SELECT m.id, m.chat_id, m.message_id, m.text, m.reply_markup, g.starts_at, g.location
       FROM bot_messages m JOIN games g ON g.id=$1
       WHERE m.kind='reminder' AND m.deleted_at IS NULL
         AND m.meta->>'game_id'=$2
         AND m.meta->>'type' IN ('auto_reminder', 'scheduled_game_reminder')
       ORDER BY m.id`,
      [gameId, String(gameId)],
    );
    if (!rows.length) return;
    const players = await loadReminderPlayers(tx, gameId);
    for (const row of rows) {
      const text = formatGameReminder({
        when: formatWhen(row.starts_at), location: row.location, players,
      });
      if (text === row.text) continue;
      try {
        await telegram.editMessageText(Number(row.chat_id), Number(row.message_id), text, {
          reply_markup: row.reply_markup || undefined,
          disable_web_page_preview: true,
        });
      } catch (error) {
        if (isMissing(error)) {
          await tx("UPDATE bot_messages SET deleted_at=NOW(), delete_reason='missing_in_chat' WHERE id=$1", [row.id]);
          continue;
        }
        if (!errorText(error).toLowerCase().includes("message is not modified")) {
          console.error("[reminders] edit failed:", errorText(error));
          continue;
        }
      }
      await tx("UPDATE bot_messages SET text=$2 WHERE id=$1", [row.id, text]);
    }
  });
}
