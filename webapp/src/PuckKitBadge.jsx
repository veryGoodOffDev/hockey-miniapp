import React from "react";

export const PUCK_KITS = [
  { kit: "main", short: "осн.", label: "Основной комплект шайб" },
  { kit: "reserve", short: "рез.", label: "Запасной комплект шайб" },
];

export default function PuckKitBadge({ kit, decorative = false }) {
  const descriptor = PUCK_KITS.find((entry) => entry.kit === kit);
  if (!descriptor) return null;
  return (
    <span
      className={`puckKitBadge puckKitBadge--${kit}`}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : descriptor.label}
      aria-hidden={decorative || undefined}
      title={descriptor.label}
    >
      <span className="puckKitBadge__puck" aria-hidden="true" />
      {descriptor.short}
    </span>
  );
}
