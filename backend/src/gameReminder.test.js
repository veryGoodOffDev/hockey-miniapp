import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { formatGameReminder, syncGameReminders } from "./gameReminder.js";

test("the reminder includes the RSVP count, names and effective positions", () => {
  const game = { when: "пятница, 20:30", location: "Арена" };
  const players = [
    { name: "Иван", position: "G", status_changed_at: "2026-01-01" },
    { name: "Анна", position: "D" },
    { name: "Олег", position: "F" },
  ];
  const text = formatGameReminder({ ...game, location: "Арена <Лёд>", players: [
    ...players, { name: "Макс & Ко", position: "D" },
  ] });
  assert.match(text, /<b>✅ Уже отметились: 4<\/b>/);
  assert.match(text, /Вратари · G \(1\)<\/b>\n<blockquote>Иван<\/blockquote>/);
  assert.match(text, /Защитники · D \(2\)<\/b>\n<blockquote>Анна\nМакс &amp; Ко<\/blockquote>/);
  assert.match(text, /Нападающие · F \(1\)<\/b>\n<blockquote>Олег<\/blockquote>/);
  assert.ok(text.includes("Арена &lt;Лёд&gt;"));
  assert.doesNotMatch(text, /2026-01-01/);
  assert.match(formatGameReminder({ ...game, players: [] }), /Уже отметились: 0<\/b>\n<i>Список пока пуст/);
});

test("oversized rosters preserve the count and the Telegram message limit", () => {
  const players = Array.from({ length: 300 }, (_, id) => ({ name: `Игрок ${id} ${"🏒".repeat(100)}`, position: "F" }));
  const text = formatGameReminder({ when: "20:30", location: "Арена", players });
  assert.ok(text.length <= 4096);
  assert.match(text, /Уже отметились: 300/);
  assert.match(text, /… ещё \d+<\/i>$/);
});

test("PostgreSQL: RSVP edits update the same standard Telegram message", {
  skip: !process.env.RSVP_TEST_DATABASE_URL,
}, async () => {
  const url = new URL(process.env.RSVP_TEST_DATABASE_URL);
  assert.equal(url.hostname, "localhost");
  assert.ok(url.pathname.endsWith("_checks"));
  const client = new pg.Client({ connectionString: url.href, ssl: false });
  await client.connect();
  const tx = (sql, params) => client.query(sql, params);
  try {
    await tx(`
      CREATE TEMP TABLE games (id INT, starts_at TIMESTAMPTZ, location TEXT);
      CREATE TEMP TABLE players (tg_id BIGINT, display_name TEXT, first_name TEXT, username TEXT, position TEXT, disabled BOOLEAN);
      CREATE TEMP TABLE guest_game_profiles (game_id INT, tg_id BIGINT, display_name TEXT, position TEXT);
      CREATE TEMP TABLE rsvps (game_id INT, tg_id BIGINT, status TEXT, pos_override TEXT, status_changed_at TIMESTAMPTZ);
      CREATE TEMP TABLE bot_messages (id BIGINT, chat_id BIGINT, message_id BIGINT, kind TEXT, text TEXT, reply_markup JSONB, meta JSONB, deleted_at TIMESTAMPTZ, delete_reason TEXT, parse_mode TEXT);
      INSERT INTO games VALUES (10, NOW(), 'Арена');
      INSERT INTO players VALUES
        (1, 'Иван', '', '', 'F', FALSE), (2, 'Анна', '', '', 'D', FALSE),
        (3, 'Олег', '', '', 'F', FALSE), (4, 'Гость', '', '', 'D', TRUE), (5, 'Ян', '', '', 'D', FALSE);
      INSERT INTO rsvps VALUES (10, 1, 'yes', 'G', '2026-01-03T10:00:00Z'),
        (10, 2, 'no', NULL, '2026-01-03T09:00:00Z'), (10, 3, 'maybe', NULL, NULL),
        (10, 4, 'yes', NULL, '2026-01-03T09:00:00Z'),
        (10, 5, 'yes', NULL, '2026-01-03T11:00:00Z');
      INSERT INTO bot_messages VALUES
        (1, -100, 88, 'reminder', 'старый текст', '{"inline_keyboard":[]}', '{"game_id":10,"type":"scheduled_game_reminder"}', NULL, NULL, NULL),
        (2, -100, 99, 'reminder', 'другое напоминание', NULL, '{"game_id":11,"type":"auto_reminder"}', NULL, NULL, NULL),
        (3, -100, 77, 'custom', 'другой пост', NULL, '{"game_id":10}', NULL, NULL, NULL);
    `);
    const calls = [];
    const sync = () => syncGameReminders(10, {
      withTransaction: async (run) => {
        await tx("BEGIN");
        try {
          await run(tx);
          await tx("COMMIT");
        } catch (error) {
          await tx("ROLLBACK");
          throw error;
        }
      },
      telegram: { editMessageText: async (...args) => { calls.push(args); } },
      formatWhen: () => "20:30",
      isMissing: () => false,
      errorText: (error) => error.message,
    });

    await sync();
    assert.deepEqual(calls[0].slice(0, 2), [-100, 88]);
    assert.deepEqual(calls[0][3].reply_markup, { inline_keyboard: [] });
    assert.match(calls[0][2], /Вратари · G \(1\)<\/b>\n<blockquote>Иван<\/blockquote>/);
    assert.equal(calls[0][3].parse_mode, "HTML");
    await sync();
    assert.equal(calls.length, 1);

    await tx("UPDATE rsvps SET status='yes', status_changed_at='2026-01-03T12:00:00Z' WHERE tg_id=2");
    await tx("DELETE FROM rsvps WHERE tg_id=1");
    await sync();
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].slice(0, 2), [-100, 88]);
    assert.match(calls[1][2], /Защитники · D \(2\)<\/b>\n<blockquote>Ян\nАнна<\/blockquote>/);
    assert.doesNotMatch(calls[1][2], /2026-01-03|11:00|12:00/);
    const { rows } = await tx("SELECT text, parse_mode FROM bot_messages WHERE id=1");
    assert.equal(rows[0].text, calls[1][2]);
    assert.equal(rows[0].parse_mode, "HTML");
  } finally {
    await client.end();
  }
});
