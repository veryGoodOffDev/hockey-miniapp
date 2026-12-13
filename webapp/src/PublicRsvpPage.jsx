import { useEffect, useMemo, useState } from "react";
import { celebrateRsvp } from "./rsvpFeedback.js";
import { POSITION_GROUPS, playerPosition } from "./rsvpPlayerOrder.js";
import GameDetailTop from "./GameDetailTop.jsx";
import RsvpStatusBlock from "./RsvpStatusBlock.jsx";
import playerAvatar from "./player.png";

const GUEST_SKILLS = {
  skill: "Общий уровень", skating: "Катание", iq: "Понимание игры",
  stamina: "Выносливость", passing: "Пас", shooting: "Бросок",
};

const STATUS_LABELS = { yes: "Буду", no: "Не буду", maybe: "Не отмечено" };
const ACCESS_ERRORS = {
  no_token: "В ссылке нет кода доступа.",
  token_not_found: "Ссылка недействительна.",
  token_used_up: "Лимит отметок по этой ссылке исчерпан.",
  game_cancelled: "Игра отменена.",
  player_disabled: "Доступ по этой ссылке закрыт.",
};
const gameDate = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow",
});

function getTokenFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get("rsvp") || params.get("t") || params.get("token") || "").trim();
}

function responseError(result) {
  return Object.assign(new Error(result?.reason), { data: result });
}

function guestPosition(player) {
  const position = playerPosition(player);
  return position === "G" || position === "D" ? position : "F";
}

function GuestProfileForm({ info, busy, onSave, onCancel }) {
  const [name, setName] = useState(info.player.name);
  const [position, setPosition] = useState(guestPosition({ position: info.player.preferred_position }));
  const [ratings, setRatings] = useState(() => Object.fromEntries(
    Object.keys(GUEST_SKILLS).map((key) => [key, info.self_ratings?.[key] ?? 5]),
  ));

  return (
    <form className="guestProfileForm" onSubmit={(event) => {
      event.preventDefault();
      onSave({ name, position, self_ratings: ratings });
    }}>
      <label>Имя на эту игру
        <input required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>Позиция на эту игру
        <select value={position} onChange={(event) => setPosition(event.target.value)}>
          <option value="G">G · Вратарь</option>
          <option value="D">D · Защитник</option>
          <option value="F">F · Нападающий</option>
        </select>
      </label>
      <fieldset>
        <legend>Самооценка навыков</legend>
        <p className="small">Самооценку увидит администратор. При подборе команд используются оценки администратора.</p>
        <div className="guestProfileForm__ratings">
          {Object.entries(GUEST_SKILLS).map(([key, label]) => (
            <label key={key}>{label}
              <select value={ratings[key]} onChange={(event) => {
                const value = Number(event.target.value);
                setRatings((previous) => ({ ...previous, [key]: value }));
              }}>
                {Array.from({ length: 10 }, (_, index) => <option key={index + 1}>{index + 1}</option>)}
              </select>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="publicRsvp__actions">
        <button className="btn" disabled={busy || !name.trim()} type="submit">Сохранить</button>
        <button className="btn secondary" disabled={busy} type="button" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  );
}

function GuestRoster({ attending, player, current }) {
  const list = attending.map((entry, index) => ({
    tg_id: entry.is_self ? "guest-self" : index,
    display_name: entry.name,
    position: guestPosition(entry),
    jersey_number: entry.jersey_number,
  }));
  const self = { tg_id: "guest-self" };
  return (
    <>
      <RsvpStatusBlock title="Буду" tone="yes" list={list} me={self} preserveOrder />
      {current === "no" && <RsvpStatusBlock title="Не буду" tone="no" me={self} list={[{
        ...self, display_name: player.name, position: guestPosition(player), jersey_number: player.jersey_number,
      }]} />}
    </>
  );
}

export default function PublicRsvpPage({ apiGet, apiPost }) {
  const token = useMemo(getTokenFromUrl, []);
  const infoPath = `/api/public/rsvp/info?t=${encodeURIComponent(token)}`;
  const [loading, setLoading] = useState(true);
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [expired, setExpired] = useState(false);
  const guest = info?.guest_game_access;
  const startsAt = Date.parse(info?.game?.starts_at);
  const endsAt = Date.parse(info?.game?.ends_at);
  const expiresAt = Date.parse(info?.limits?.expires_at);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (!token) throw responseError({ reason: "no_token" });
        const result = await apiGet(infoPath, { signal: controller.signal });
        if (!result?.ok) throw responseError(result);
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setInfo(result);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          const reason = e?.data?.reason;
          if (reason === "token_expired") setExpired(true);
          else setError(ACCESS_ERRORS[reason] || "Не удалось открыть ссылку. Попробуйте обновить страницу.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [apiGet, infoPath, token]);

  useEffect(() => {
    if (!guest || !Number.isFinite(expiresAt)) return;
    if (now >= expiresAt) {
      setExpired(true);
      setInfo(null);
      return;
    }
    const next = Math.min(...[startsAt, endsAt, expiresAt].filter((time) => time > now));
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - now, 2147483647));
    return () => clearTimeout(timer);
  }, [guest, now, startsAt, endsAt, expiresAt]);

  function handleError(e) {
    const reason = e?.data?.reason;
    if (reason === "token_expired") {
      setInfo(null);
      setExpired(true);
    } else if (ACCESS_ERRORS[reason]) {
      setInfo(null);
      setError(ACCESS_ERRORS[reason]);
    } else if (reason === "game_closed") {
      setInfo((previous) => previous && { ...previous, can_vote: false, can_edit_profile: false });
      if (!guest) setError("Приём отметок закрыт.");
    } else if (reason === "bad_guest_profile") {
      setError("Проверьте имя, позицию и оценки от 1 до 10.");
    } else {
      setError("Не удалось сохранить изменения. Попробуйте ещё раз.");
    }
  }

  async function vote(status, event) {
    if (busy || (guest && (!info.can_vote || Date.now() >= startsAt || info.current_status === status))) return;
    const origin = event?.currentTarget?.getBoundingClientRect();
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const result = await apiPost("/api/public/rsvp", { token, status });
      if (!result?.ok) throw responseError(result);
      celebrateRsvp(status, origin);
      setDone(true);
      if (guest) {
        const updated = await apiGet(infoPath);
        if (!updated?.ok) throw responseError(updated);
        setNow(Date.now());
        if (Date.now() < Date.parse(updated.limits.expires_at)) setInfo(updated);
      } else {
        setInfo((previous) => ({ ...previous, current_status: status }));
      }
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(profile) {
    if (busy || !info?.can_edit_profile || Date.now() >= startsAt) return;
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const result = await apiPost("/api/public/rsvp/profile", { token, ...profile });
      if (!result?.ok) throw responseError(result);
      const updated = await apiGet(infoPath);
      if (!updated?.ok) throw responseError(updated);
      setNow(Date.now());
      setInfo(updated);
      setEditing(false);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(false);
    }
  }

  const current = info?.current_status || "maybe";
  const canVote = guest ? info.can_vote && now < startsAt : !done;

  if (expired) {
    return (
      <main className="publicRsvp publicRsvp--expired">
        <section className="publicRsvpExpired" aria-labelledby="expired-invitation-title" role="status">
          <span className="publicRsvpExpired__icon" aria-hidden="true">⌛</span>
          <h1 id="expired-invitation-title">Ой, ссылка протухла!</h1>
          <p>Попроси у того, кто пригласил тебя, свежую ссылку.</p>
        </section>
      </main>
    );
  }

  if (guest) {
    const canEdit = info.can_edit_profile && canVote;
    const finished = now >= endsAt;
    return (
      <main className="publicRsvp publicRsvp--guest">
        <header className="guestProfile">
          <img src={playerAvatar} className="guestProfile__avatar" width="88" height="88" alt="" />
          <h1>{info.player.name}</h1>
          <span className="guestProfile__position">{POSITION_GROUPS.find(({ position }) => position === guestPosition(info.player))?.title}</span>
          {canEdit && !editing && (
            <button type="button" className="btn secondary" disabled={busy} onClick={() => {
              setError("");
              setEditing(true);
            }}>Редактировать</button>
          )}
        </header>
        {canEdit && editing && <GuestProfileForm info={info} busy={busy} onSave={saveProfile} onCancel={() => {
          setError("");
          setEditing(false);
        }} />}
        {error && <p role="alert">{error}</p>}
        <GameDetailTop game={info.game} when={gameDate.format(new Date(info.game.starts_at))}
          status={finished ? "Игра прошла" : canVote ? "Запланирована" : "Приём отметок закрыт"}
          myRsvp={current} locked={!canVote} lockedText={finished ? "Игра завершена. Отметки закрыты." : "Приём отметок закрыт."}
          busy={busy} onRsvp={vote} onVideo={(url) => window.open(url, "_blank", "noopener,noreferrer")} />
        {done && <p className="small" role="status">Отметка сохранена.</p>}
        <GuestRoster attending={info.attending} player={info.player} current={current} />
      </main>
    );
  }

  return (
    <main className="publicRsvp">
      <h1>Отметка на игру</h1>
      {loading && <p role="status">Загружаю…</p>}
      {error && <p role="alert">{error}</p>}
      {info && (
        <>
          <section className="card" aria-label="Детали игры">
            <h2>Игра</h2>
            <p>📅 {info.game.starts_at ? gameDate.format(new Date(info.game.starts_at)) : "—"}</p>
            <p>📍 {info.game.location || "—"}</p>
            <div className="publicRsvp__player">
              <strong>{info.player.name}</strong>
              {info.player.jersey_number != null && <span>№ {info.player.jersey_number}</span>}
            </div>
            <p>Ваша отметка · <strong>{STATUS_LABELS[current]}</strong></p>
            {canVote ? (
              <div className="publicRsvp__actions">
                <button className="btn" disabled={busy} onClick={(event) => vote("yes", event)}>Буду</button>
                <button className="btn secondary" disabled={busy} onClick={(event) => vote("no", event)}>Не буду</button>
                <button className="btn secondary" disabled={busy} onClick={(event) => vote("maybe", event)}>Сбросить</button>
              </div>
            ) : null}
            {done && <p className="small" role="status">Отметка сохранена.</p>}
          </section>
        </>
      )}
    </main>
  );
}
