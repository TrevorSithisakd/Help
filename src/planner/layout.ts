import type { Occ } from "./select";

export type Placed = Occ & { /** Minutes from midnight, for drawing */ top: number; height: number; /** Minutes of height not covered by a later block */ clear: number; left: number; width: number; inset: number; z: number };

/** Minutes of height that a title needs, given how far in and how wide its block is. */
export type Need = (o: Occ, inset: number, share: number) => number;

/**
 * Wide days put overlapping blocks side by side when their titles fit. Narrow days stack them like cards, each a little lower and
 * further in than the one before, so every title stays readable even when they all start together.
 */
export function place(occs: Occ[], wide: boolean, titleMins: number, need: Need = () => titleMins): Placed[] {
  const out: Placed[] = occs.map((o) => ({ ...o, top: o.start!, height: Math.max(o.mins, titleMins), clear: Math.max(o.mins, titleMins), left: 0, width: 1, inset: 0, z: 1 }));
  let group: Placed[] = [];
  let end = -1;
  const finish = () => {
    if (group.length > 1) {
      if (!wide || !columns(group, need)) cascade(group, need);
    }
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
/** Side by side, unless that would leave some title too little room. */
function columns(g: Placed[], need: Need) {
  const ends: number[] = [];
  const col = g.map((p) => {
    let c = ends.findIndex((e) => e <= p.top);
    if (c < 0) c = ends.length;
    ends[c] = p.top + p.height;
    return c;
  });
  if (g.some((p) => need(p, 0, 1 / ends.length) > p.height)) return false;
  g.forEach((p, i) => ((p.left = col[i] / ends.length), (p.width = 1 / ends.length)));
  return true;
}
function cascade(g: Placed[], need: Need) {
  g.forEach((p, i) => {
    const under = g.slice(0, i).filter((q) => q.top + q.height > p.start!);
    const prev = under.at(-1);
    const bottom = p.start! + p.height;
    p.inset = under.length ? Math.min(4, Math.max(...under.map((q) => q.inset)) + 1) : 0;
    if (prev) p.top = Math.max(p.start!, prev.top + need(prev, prev.inset, 1));
    p.height = Math.max(bottom - p.top, need(p, p.inset, 1));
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
