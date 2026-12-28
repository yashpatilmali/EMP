import { useState } from "react";
import { MAX_SEAT_COLUMNS, firstSeats, roomLayout } from "@shared/planner.js";

/**
 * A room's columns of benches, entered one column at a time starting with the
 * column farthest from the entry: type the benches of the next column and add it.
 */
export function BenchesEditor({ benches, onChange }) {
  const [next, setNext] = useState("");
  const full = benches.length >= MAX_SEAT_COLUMNS;
  const ok = Number.parseInt(next, 10) > 0;
  // The number is kept after adding, so a run of equal columns is one click each.
  const add = () => ok && !full && onChange([...benches, Number.parseInt(next, 10)]);
  const label = (c) => `Column ${c + 1}${c === 0 ? " · far side" : ""}`;

  return (
    <div className="benches-editor">
      {benches.map((b, c) => (
        <div key={c} className="bench-col">
          <span className="label">{label(c)}</span>
          <span className="bench-input">
            <input className={`xs ${Number(b) > 0 ? "" : "invalid"}`} type="number" min="1" value={b} aria-label={`Benches in column ${c + 1}`}
              onChange={(e) => onChange(benches.map((x, k) => (k === c ? e.target.value : x)))} />
            <button className="link danger" title={`Remove column ${c + 1}`} aria-label={`Remove column ${c + 1}`}
              onClick={() => onChange(benches.filter((_, k) => k !== c))}>×</button>
          </span>
        </div>
      ))}
      {full ? <p className="muted">{MAX_SEAT_COLUMNS} columns at most fit on the seating plan.</p> : (
        <div className="bench-col adding">
          <span className="label">{label(benches.length)}</span>
          <span className="bench-input">
            <input className="xs" type="number" min="1" value={next} placeholder="Benches" aria-label={`Benches in column ${benches.length + 1}`}
              onChange={(e) => setNext(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
            <button disabled={!ok} onClick={add}>+ Add column</button>
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * The room seen from above: the board at the front, column 1 on the side away
 * from the entry and the entry beside the last column; each column's benches
 * are numbered from the front. `seats` (optional) holds
 * the group key of each seat, column by column, for the colours.
 */
export function RoomDiagram({ benches, seats, color }) {
  const layout = roomLayout({ benches });
  const first = firstSeats(layout.benches);
  return (
    <figure className="room-diagram">
      <div className="room-plan" role="img"
        aria-label={`Room plan: ${layout.cols} columns of ${layout.benches.join(", ")} benches, column 1 farthest from the entry`}>
        <div className="board">BOARD</div>
        <span className="door" />
        <span className="entry">ENTRY</span>
        {layout.cols === 0 ? <p className="muted room-empty">Add the columns of benches to see the room.</p> : (
          <div className="room-cols">
            {layout.benches.map((n, c) => (
              <div className="room-col" key={c}>
                <span className="col-head">C{c + 1}</span>
                {Array.from({ length: n }, (_, r) => {
                  const key = seats?.[c]?.[r];
                  return (
                    <span key={r} title={`Column ${c + 1}, seat ${first[c] + r}`}
                      className={`bench ${seats && !key ? "free" : ""}`}
                      style={key ? { background: color(key), borderColor: color(key), color: "#fff" } : undefined}>
                      {first[c] + r}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      <figcaption>
        {layout.cols} column{layout.cols === 1 ? "" : "s"} · {layout.capacity} seats · filled from column 1, farthest from the entry
        {seats && " · grey seats are empty"}
      </figcaption>
    </figure>
  );
}
