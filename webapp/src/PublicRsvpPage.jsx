import { useEffect, useMemo, useState } from "react";
import { celebrateRsvp } from "./rsvpFeedback.js";
import { POSITION_GROUPS, playerPosition } from "./rsvpPlayerOrder.js";

const STATUS_LABELS = { yes: "Буду", no: "Не буду", maybe: "Не отмечено" };
const ACCESS_ERRORS = {
  no_token: "В ссылке нет кода доступа.",
  token_not_found: "Ссылка недействительна.",
  token_expired: "Срок действия ссылки истёк.",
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

function GuestRoster({ attending, player, current }) {
  return (
    <>
      <section className="card" aria-label="Буду">
        <h2>Буду · {attending.length}</h2>
        {!attending.length && <p className="small">Пока никто не отметился.</p>}
        {POSITION_GROUPS.map(({ position, title, icon }) => {
          const players = attending.filter((entry) => guestPosition(entry) === position);
          if (!players.length) return null;
          return (
            <div className="publicRsvp__group" key={position}>
              <h3>{icon} {title} · {position}</h3>
              <ul>
                {players.map((entry, index) => (
                  <li key={index}>{entry.name}{entry.is_self && <span className="badgeMini">Вы</span>}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      {current === "no" && (
        <section className="card" aria-label="Не буду">
          <h2>Не буду</h2>
          <div className="row">{player.name} <span className="badgeMini">Вы</span></div>
        </section>
      )}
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
  const [now, setNow] = useState(Date.now);
  const [expired, setExpired] = useState(false);
  const guest = info?.guest_game_access;
  const startsAt = Date.parse(info?.game?.starts_at);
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
          setError(ACCESS_ERRORS[e?.data?.reason] || "Не удалось открыть ссылку. Попробуйте обновить страницу.");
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
    const next = startsAt > now ? Math.min(startsAt, expiresAt) : expiresAt;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - now, 2147483647));
    return () => clearTimeout(timer);
  }, [guest, now, startsAt, expiresAt]);

  function handleError(e) {
    const reason = e?.data?.reason;
    if (ACCESS_ERRORS[reason]) {
      setInfo(null);
      setError(ACCESS_ERRORS[reason]);
    } else if (reason === "game_closed") {
      setInfo((previous) => previous && { ...previous, can_vote: false });
      if (!guest) setError("Приём отметок закрыт.");
    } else {
      setError("Не удалось обновить страницу игры. Попробуйте ещё раз.");
    }
  }

  async function vote(status, event) {
    if (busy || (guest && !info.can_vote)) return;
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

  const current = info?.current_status || "maybe";
  const canVote = guest ? info.can_vote && now < startsAt : !done;

  return (
    <main className="publicRsvp">
      <h1>{guest ? "Гостевой доступ к игре" : "Отметка на игру"}</h1>
      {loading && <p role="status">Загружаю…</p>}
      {expired && <p role="status">{ACCESS_ERRORS.token_expired}</p>}
      {error && !expired && <p role="alert">{error}</p>}
      {info && !expired && (
        <>
          <section className="card" aria-label="Детали игры">
            <h2>Игра</h2>
            <p>📅 {info.game.starts_at ? gameDate.format(new Date(info.game.starts_at)) : "—"}</p>
            <p>📍 {info.game.location || "—"}</p>
            <div className="publicRsvp__player">
              <strong>{info.player.name}</strong>
              {info.player.jersey_number != null && <span>№ {info.player.jersey_number}</span>}
              {guest && <span className="badgeMini">{POSITION_GROUPS.find(({ position }) => position === guestPosition(info.player))?.title}</span>}
            </div>
            <p>Ваша отметка · <strong>{STATUS_LABELS[current]}</strong></p>
            {canVote ? (
              <div className="publicRsvp__actions">
                <button className="btn" disabled={busy || (guest && current === "yes")} onClick={(event) => vote("yes", event)}>Буду</button>
                <button className="btn secondary" disabled={busy || (guest && current === "no")} onClick={(event) => vote("no", event)}>Не буду</button>
                {!guest && <button className="btn secondary" disabled={busy} onClick={(event) => vote("maybe", event)}>Сбросить</button>}
              </div>
            ) : guest && <p className="small">Приём отметок закрыт.</p>}
            {done && <p className="small" role="status">Отметка сохранена.</p>}
          </section>
          {guest && <GuestRoster attending={info.attending} player={info.player} current={current} />}
        </>
      )}
    </main>
  );
}
