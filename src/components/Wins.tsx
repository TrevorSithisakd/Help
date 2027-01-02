import { useState } from "react";
import { relativeDay } from "../planner/dates";
import type { Win } from "../planner/checkins";
import { goalClass, goalName } from "./bits";

/** What went well, newest first. With more than one goal in the list, each says which one it was for. */
export function WinList({ list, goals }: { list: Win[]; goals?: boolean }) {
  const [all, setAll] = useState(false), shown = all ? list : list.slice(0, 7);
  return (
    <>
      <ul className="wins">
        {shown.map((w) => <li key={w.date} className={`line ${goalClass(w.goal)}`}>{goals && <span className="dot" />}<span className="grow">{w.text}{goals && <span className="t-callout dim sub">{goalName(w.goal)}</span>}</span><span className="t-callout dim">{relativeDay(w.date)}</span></li>)}
      </ul>
      {list.length > shown.length && <button type="button" className="plain" onClick={() => setAll(true)}>Show {list.length - shown.length} More</button>}
    </>
  );
}
