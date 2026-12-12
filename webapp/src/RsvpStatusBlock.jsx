import PuckKitBadge from "./PuckKitBadge.jsx";
import MatchAwardBadge from "./MatchAwardBadge.jsx";
import TeamColorMark from "./TeamColorMark.jsx";
import { playerTeamColor } from "./teamColors.js";
import React, { useMemo } from "react";
import { rsvpPlayersForDisplay, playerName } from "./rsvpPlayerOrder.js";
export default function RsvpStatusBlock({
  title,
  tone,
  list = [],
  isAdmin,
  me,
  setPosPopup,
  teams = null,
  bestPlayerId = null,
  previousAward = null,
  puckKitHolders = [],
  view = "list",
  preserveOrder = false,
}) {
  const players = useMemo(
    () => rsvpPlayersForDisplay(list, tone, view, bestPlayerId, preserveOrder),
    [list, tone, view, bestPlayerId, preserveOrder],
  );
  return (
    <section
      className={`rsvpRoster rsvpRoster--${tone}${view === "chips" ? " rsvpRoster--chips" : ""}`}
      aria-label={title}
    >
      <header className="rsvpRoster__header">
        <div className="rsvpRoster__heading">
          <span className="rsvpRoster__led" aria-hidden="true" />
          <h4>{title}</h4>
        </div>
        <span
          className="rsvpRoster__total"
          aria-label={`${list.length} игроков`}
        >
          {list.length}
        </span>
      </header>
      {!list.length ? (
        <p className="rsvpRoster__empty">Пока нет игроков</p>
      ) : (
        <ol className="rsvpRoster__list">
          {players.map(({ player: p, group }, index) => {
            const mine =
                me?.tg_id != null && String(me.tg_id) === String(p.tg_id),
              number = p.jersey_number,
              hasNumber =
                number !== null &&
                number !== undefined &&
                number !== "" &&
                Number.isFinite(Number(number)),
              override = !!String(p.pos_override || "").trim();
            const winner =
              bestPlayerId != null && String(bestPlayerId) === String(p.tg_id);
            const color =
              tone === "yes" ? playerTeamColor(teams, p.tg_id) : null;
            const puckKits = puckKitHolders.filter((holder) => String(holder.tg_id) === String(p.tg_id));
            const editable = isAdmin && typeof setPosPopup === "function" &&
              (tone === "yes" || (!p.is_guest && p.player_kind !== "guest"));
            const Row = editable ? "button" : "div";
            return (
              <li
                key={p.tg_id}
                className={winner ? "rsvpRoster__winnerItem" : undefined}
              >
                <Row
                  className={`rsvpRoster__player position-${group.position} ${mine ? "isMine" : ""} ${winner ? "isMatchWinner" : ""}`}
                  {...(editable
                    ? {
                        type: "button",
                        onClick: (event) => {
                          event.stopPropagation();
                          setPosPopup(p);
                        },
                        title: "Действия с игроком",
                      }
                    : {})}
                >
                  <span className="rsvpRoster__ordinal" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span
                    className="rsvpRoster__position"
                    title={
                      override ? "Позиция изменена для этой игры" : group.title
                    }
                  >
                    {group.position}
                    {override ? "*" : ""}
                  </span>
                  <span className="rsvpRoster__identity">
                    {winner && (
                      <span className="rsvpRoster__awardTitle">
                        Топ игрок матча
                      </span>
                    )}
                    <span className="rsvpRoster__nameLine">
                      {color && <TeamColorMark color={color} />}
                      <span className="rsvpRoster__name">
                        {playerName(p)}
                        {winner && <MatchAwardBadge />}
                      </span>
                      {puckKits.map(({ kit }) => <PuckKitBadge key={kit} kit={kit} />)}
                      {mine && <span className="rsvpRoster__you">Вы</span>}
                    </span>
                    {previousAward?.tg_id != null &&
                      String(previousAward.tg_id) === String(p.tg_id) && (
                        <span
                          className="rsvpRoster__previousAward"
                          title="Держатель овечки. Не забудьте принести трофей на эту игру."
                        >
                          <MatchAwardBadge previous decorative />
                          <span>{previousAward.next_player_not_selected ? "Следующий игрок не выбран" : "В прошлой игре"}</span>
                        </span>
                      )}
                    {(p.is_guest || p.auto_no) && (
                      <span className="rsvpRoster__details">
                        {[
                          p.is_guest ? "Гость" : null,
                          p.auto_no ? "Автоматическая отметка" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  {(hasNumber || (isAdmin && p.skill != null)) && (
                    <span className="rsvpRoster__meta">
                      {hasNumber && (
                        <span className="rsvpRoster__number">
                          № {Math.trunc(Number(number))}
                        </span>
                      )}
                      {isAdmin && p.skill != null && (
                        <span className="rsvpRoster__skill">
                          Навык <b>{p.skill}</b>
                        </span>
                      )}
                    </span>
                  )}
                </Row>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
