import { safeUrl, siteName } from "./links";

/** What another app on the phone shared. Browsers send the page's name as the subject and its address as the text, and other apps mix the two. */
export function readShared(subject: string, text: string): { title: string; url: string | null } {
  const found = text.match(/https?:\/\/\S+/)?.[0].replace(/[).,;!?'"»”]+$/, "") ?? null;
  const url = found && safeUrl(found);
  // "Worth reading: (address)." leaves only the words.
  const line = (url ? text.replace(found!, " ").replace(/[\s:(–-]+[).,;!?]*(?=\s*$)/gm, "") : text).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find(Boolean);
  return { title: (subject.replace(/\s+/g, " ").trim() || line || (url ? siteName(url) : "")).slice(0, 200), url };
}
