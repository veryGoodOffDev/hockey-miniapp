export const REMINDER_PARSE_MODE = "HTML";

const POSITIONS = [
  ["G", "🥅 Вратари"],
  ["D", "🛡 Защитники"],
  ["F", "🏒 Нападающие"],
];

function reminderText(value, limit) {
  const clean = String(value).replace(/\s+/gu, " ").trim();
  return Array.from(clean).slice(0, limit).join("")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function formatGameReminder({ when, location, players }) {
  const header = [
    "<b>🏒 Напоминание об игре</b>",
    `📅 <b>${reminderText(when, 100)}</b>`,
    `📍 ${reminderText(location || "—", 200)}`,
    `\n<b>✅ Уже отметились: ${players.length}</b>`,
  ].join("\n");
  if (!players.length) return `${header}\n<i>Список пока пуст</i>`;

  const groups = { G: [], D: [], F: [] };
  for (const { name, position } of players) {
    const role = position === "G" || position === "D" ? position : "F";
    groups[role].push(reminderText(name, 100));
  }

  let message = header;
  let shown = 0;
  for (const [position, label] of POSITIONS) {
    const names = groups[position];
    if (!names.length) continue;
    const heading = `\n\n<b>${label} · ${position} (${names.length})</b>\n<blockquote>`;
    let roster = "";
    const shownBeforeGroup = shown;
    for (const name of names) {
      const entry = roster ? `\n${name}` : name;
      if (message.length + heading.length + roster.length + entry.length + 50 > 4096) break;
      roster += entry;
      shown++;
    }
    if (roster) message += `${heading}${roster}</blockquote>`;
    if (shown - shownBeforeGroup < names.length) break;
  }
  return shown === players.length ? message : `${message}\n\n<i>… ещё ${players.length - shown}</i>`;
}

export async function loadReminderPlayers(q, gameId) {
  const { rows } = await q(
    `SELECT COALESCE(gp.display_name, NULLIF(BTRIM(p.display_name), ''),
                     NULLIF(BTRIM(p.first_name), ''),
                     NULLIF(BTRIM(p.username), ''), p.tg_id::text) AS name,
            COALESCE(r.pos_override, gp.position, p.position) AS position
     FROM rsvps r JOIN players p ON p.tg_id=r.tg_id
     LEFT JOIN guest_game_profiles gp ON gp.game_id=r.game_id AND gp.tg_id=r.tg_id
     WHERE r.game_id=$1 AND r.status='yes' AND p.disabled=FALSE
     ORDER BY CASE COALESCE(r.pos_override, gp.position, p.position)
                WHEN 'G' THEN 1 WHEN 'D' THEN 2 ELSE 3 END,
              r.status_changed_at ASC NULLS LAST, name, p.tg_id`,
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
      `SELECT m.id, m.chat_id, m.message_id, m.text, m.parse_mode, m.reply_markup, g.starts_at, g.location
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
      if (text === row.text && row.parse_mode === REMINDER_PARSE_MODE) continue;
      try {
        await telegram.editMessageText(Number(row.chat_id), Number(row.message_id), text, {
          parse_mode: REMINDER_PARSE_MODE,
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
      await tx("UPDATE bot_messages SET text=$2, parse_mode=$3 WHERE id=$1", [row.id, text, REMINDER_PARSE_MODE]);
    }
  });
}
