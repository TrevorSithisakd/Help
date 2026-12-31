/** Returns a clean address, or null unless it is a web page or an email address. */
export function safeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /[\u0000-\u0020]/.test(s)) return null;
  const scheme = s.match(/^([a-z][a-z\d+.-]*):/i)?.[1].toLowerCase();
  const isPort = /^[\w.-]+:\d+(\/|$)/.test(s);
  if (scheme && !isPort && !["http", "https", "mailto"].includes(scheme)) return null;
  if (!scheme && /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(s)) return `mailto:${s}`;
  try {
    const u = new URL(scheme && !isPort ? s : `https://${s}`);
    if (u.protocol === "mailto:") return u.href;
    return u.hostname.includes(".") || u.hostname === "localhost" ? u.href : null;
  } catch {
    return null;
  }
}
export const siteName = (url: string) => {
  const u = new URL(url);
  return u.protocol === "mailto:" ? u.pathname : u.hostname.replace(/^www\./, "");
};
