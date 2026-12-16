const DEFAULT_MINI_APP_ORIGIN = "https://hockey-webapp.onrender.com";

export function miniAppOrigin(value = process.env.MINI_APP_ORIGIN) {
  const configured = value?.trim();
  if (!configured) return DEFAULT_MINI_APP_ORIGIN;

  try {
    const url = new URL(configured.includes("://") ? configured : `https://${configured}`);
    if (url.protocol === "https:" && !url.username && !url.password) return url.origin;
  } catch {
    // Use the working frontend when the configured domain is invalid.
  }
  return DEFAULT_MINI_APP_ORIGIN;
}

export function guestInviteUrl(token) {
  const url = new URL("/", miniAppOrigin());
  url.searchParams.set("rsvp", token);
  return url.href;
}
