import type { Occ } from "./select";

export type Placed = Occ & { /** Minutes from midnight, for drawing */ top: number; height: number; /** Minutes of height not covered by a later block */ clear: number; left: number; width: number; inset: number; z: number };

/**
 * Wide days put overlapping blocks side by side. Narrow days stack them like cards, each a little lower and
 * further in than the one before, so every title stays readable even when they all start together.
 */
export function place(occs: Occ[], wide: boolean, titleMins: number): Placed[] {
  const out: Placed[] = occs.map((o) => ({ ...o, top: o.start!, height: Math.max(o.mins, titleMins), clear: Math.max(o.mins, titleMins), left: 0, width: 1, inset: 0, z: 1 }));
  let group: Placed[] = [];
  let end = -1;
  const finish = () => {
    if (group.length > 1) (wide ? columns : cascade)(group, titleMins);
    group = [];
  };
  for (const p of out) {
    if (p.top >= end) finish();
    group.push(p);
    end = Math.max(group.length === 1 ? 0 : end, p.top + p.height);
  }
  finish();
  return out;
}
function columns(g: Placed[]) {
  const ends: number[] = [];
  const col = g.map((p) => {
    let c = ends.findIndex((e) => e <= p.top);
    if (c < 0) c = ends.length;
    ends[c] = p.top + p.height;
    return c;
  });
  g.forEach((p, i) => ((p.left = col[i] / ends.length), (p.width = 1 / ends.length)));
}
function cascade(g: Placed[], titleMins: number) {
  g.forEach((p, i) => {
    const under = g.slice(0, i).filter((q) => q.top + q.height > p.start!);
    const prev = under.at(-1);
    const bottom = p.start! + p.height;
    if (prev) p.top = Math.max(p.start!, prev.top + titleMins);
    p.height = Math.max(bottom - p.top, titleMins);
    p.inset = under.length ? Math.min(4, Math.max(...under.map((q) => q.inset)) + 1) : 0;
    p.z = i + 1;
  });
  g.forEach((p, i) => {
    const next = g.slice(i + 1).find((q) => q.top < p.top + p.height);
    p.clear = next ? next.top - p.top : p.height;
  });
}

/** Gaps of an hour or more left today, between now and 11 pm. */
export function freeTime(occs: Occ[], from: number, to = 23 * 60) {
  const out: { start: number; mins: number }[] = [];
  let at = Math.max(from, 0);
  for (const o of [...occs].sort((a, b) => a.start! - b.start!)) {
    if (o.start! >= to) break;
    if (o.start! - at >= 60) out.push({ start: at, mins: o.start! - at });
    at = Math.max(at, o.start! + o.mins);
  }
  if (to - at >= 60) out.push({ start: at, mins: to - at });
  return out;
}
