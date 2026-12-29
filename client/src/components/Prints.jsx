// Bench slips, door notices and corridor posters, printed from the browser. They are made from the same
// layout as the documents (planner.js), so every seat and roll number is that of the seating plan.

import { Fragment, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { benchSlips, directionPosters, examLabel, examLines } from "@shared/planner.js";
import { fullName } from "@shared/college.js";
import { useBrand } from "../brand.jsx";
import { clock, dmy } from "../lib/form.js";

const PRINTS = [
  {
    kind: "slips", title: "Bench slips", page: "A4 portrait",
    about: "One slip for each student, to paste on the bench: seat number, roll number and subject. 24 on a sheet with cutting lines; each room starts a new sheet.",
  },
  {
    kind: "notices", title: "Door notices", page: "A4 portrait",
    about: "One page for the door of each room: the room number, date and time, and the roll numbers of each exam seated there.",
  },
  {
    kind: "posters", title: "Corridor posters", page: "A4 landscape",
    about: "One poster for each exam, with an arrow to its rooms, e.g. BE SEM-I → Room D5/D106. Choose the arrows for the place where you put it up.",
  },
];
const ARROWS = [["left", "Left", 180], ["up", "Straight ahead", 270], ["right", "Right", 0]]; // direction, name, turn in degrees

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "Room D5/D106"; a name that already says what it is ("Drawing Hall") is left as it is. */
const roomTitle = (name) => (/\b(room|hall|lab|laboratory|library|auditorium)\b/i.test(name) ? name : `Room ${name}`);
/** "A - B, C, D - E" as ["A - B,", "C,", "D - E"]: each part is kept on one line. */
const rollParts = (rollRange) => rollRange.split(", ").map((range, i, all) => {
  const [first, last] = range.split(" - ");
  return `${first === last ? first : range}${i < all.length - 1 ? "," : ""}`; // one student is not a range
});

// ------------------------------------------------------------------ text sizes

const FONT = '"Segoe UI", Arial, "Liberation Sans", sans-serif'; // of the printed pages
const POINTS = 72 / 25.4; // in a millimetre
const pen = document.createElement("canvas").getContext("2d"); // measures text in that font

/** Length (mm) of a line of text at `size` pt. */
function lengthOf(text, size, weight = "bold") {
  pen.font = `${weight} 100px ${FONT}`;
  return (pen.measureText(text.trimEnd()).width / 100) * (size / POINTS);
}

/** The pieces of a text that are not broken themselves: a line ends after a space, or after a hyphen before a letter. */
const pieces = (text) => text.split(/(?<=\s)|(?<=-)(?=[^\d\s])/);

/** Lines that the pieces take in `width` mm at `size` pt; Infinity when one of them is longer than a line. */
function linesOf(parts, width, size, weight) {
  let lines = 1;
  let line = "";
  for (const part of parts) {
    if (lengthOf(part, size, weight) > width) return Infinity;
    if (lengthOf(line + part, size, weight) > width) {
      lines += 1;
      line = "";
    }
    line += part;
  }
  return lines;
}
const rollLines = (rollRange, width, size, weight) => linesOf(rollParts(rollRange).map((part) => `${part} `), width, size, weight);

/** The largest size (pt), `max` at most, at which `text` fits in `width` mm on `lines` lines; below 6.5 pt it could not be read. */
function fit(text, width, max, lines = 1, weight = "bold") {
  let size = max;
  while (size > 6.5 && linesOf(pieces(text), width, size, weight) > lines) size -= 0.5;
  return size;
}
/** The same for the name of a room, which may take two lines of `half` pt when it is long. */
const fitRoom = (name, width, max, half) => Math.max(fit(name, width, max), fit(name, width, half, 2));

// ------------------------------------------------------------------ pages

const SLIPS_PER_SHEET = 24; // 3 across, 8 down
/** The slips of each room cut into sheets: [{ room, slips }]. */
function slipSheets(ctx) {
  return benchSlips(ctx).flatMap(({ room, slips }) => Array.from({ length: Math.ceil(slips.length / SLIPS_PER_SHEET) }, (_, i) => (
    { room, slips: slips.slice(i * SLIPS_PER_SHEET, (i + 1) * SLIPS_PER_SHEET) })));
}

const NOTICE = { width: 185.4, height: 270 }; // mm of the page inside its margins, with 3 mm to spare below
/** The table of a notice at `size` pt: its columns and height (mm), with the measures of `.notice table` in styles.css. */
function noticeTable(groups, size) {
  const em = size / POINTS;
  const cell = (scale = 1) => 1.4 * em * scale + 0.4; // padding and borders
  const width = (texts, scale = 1) => Math.max(...texts.map((t) => lengthOf(t, size * scale))) + cell(scale) + 0.4; // a little to spare
  const exam = width(["Examination", ...groups.flatMap(({ group }) => examLines(group))]);
  const rolls = width(groups.flatMap((rg) => rg.rolls.map((roll) => `${roll} - ${roll},`)), 1.09); // a range, or two roll numbers, on a line
  const count = width(["Students"]);
  const subject = NOTICE.width - exam - rolls - count;
  const row = (lines, scale = 1) => (1.25 * lines + 1.2) * em * scale + 0.3;
  const height = groups.reduce((mm, { group, rollRange }) => mm + Math.max(
    row(2),
    row(1 + linesOf(pieces(group.name), subject - cell() - 0.4, size, "normal")),
    row(rollLines(rollRange, rolls - cell(1.09), size * 1.09), 1.09),
  ), 3 * row(1, 1.13));
  return { exam, rolls, count, height };
}

/**
 * The size (pt) of the room's name and of the table, so that the notice is one page. In a room with many exams
 * (`crowded`) the name gives way first and then the table; `over`: a second sheet is needed all the same.
 */
function noticeSizes({ name, groups }) {
  const title = pieces(roomTitle(name));
  const height = (size, text, rest) => rest + linesOf(title, 184, size) * 1.05 * (size / POINTS) + noticeTable(groups, text).height;
  const large = fitRoom(roomTitle(name), 184, 88, 56);
  if (height(large, 11.5, 77) <= NOTICE.height) return { size: large, text: 11.5 }; // 77 mm: letterhead, date and spaces
  const small = fitRoom(roomTitle(name), 184, 56, 32);
  let text = 11.5;
  while (text > 7 && height(small, text, 56) > NOTICE.height) text -= 0.5;
  return { crowded: true, size: small, text, over: height(small, text, 56) > NOTICE.height };
}

const POSTER_HEIGHT = 120; // mm left for the rooms below the heading and the name of the exam
/** Height (mm) of a room on the poster with its exams in `size` pt, with the measures of `.poster-room` in styles.css. */
function roomHeight(groups, size = 13) {
  const line = (1.22 * size) / POINTS;
  const list = groups.reduce((mm, rg) => mm + 1.5 + line * (1 + rollLines(rg.rollRange, 115, size, "normal")), -1.5);
  return 6.5 + Math.max(22, list);
}
/** An exam's rooms on as many posters as they need: [{ exam, rooms, page, pages }]. */
function posterPages(ctx) {
  return directionPosters(ctx).flatMap(({ exam, rooms }) => {
    const pages = [];
    let left = 0; // mm still free on the last poster
    for (const room of rooms) {
      const parts = []; // the exams of the room; more than one part only when a poster cannot hold them all
      for (const rg of room.groups) {
        const part = parts[parts.length - 1];
        if (part && roomHeight([...part, rg]) <= POSTER_HEIGHT) part.push(rg);
        else parts.push([rg]);
      }
      for (const groups of parts) {
        let size = 13; // smaller only for an exam with more single roll numbers than a poster holds
        while (size > 7 && roomHeight(groups, size) > POSTER_HEIGHT) size -= 0.5;
        const height = roomHeight(groups, size);
        if (height > left) {
          pages.push([]);
          left = POSTER_HEIGHT;
        }
        pages[pages.length - 1].push({ name: room.name, groups, size });
        left -= height;
      }
    }
    return pages.map((list, i) => ({ exam, rooms: list, page: i + 1, pages: pages.length }));
  });
}

// ------------------------------------------------------------------ on the page

/** What can be printed, how much paper it takes, and the arrows of the posters. `ctx` is null while details are missing. */
export function PrintsSection({ ctx, busy, arrows, onArrow, onPrint }) {
  const slips = ctx && slipSheets(ctx);
  const amount = {
    slips: ctx && `${plural(slips.reduce((n, s) => n + s.slips.length, 0), "slip")} on ${plural(slips.length, "sheet")}`,
    notices: ctx && plural(ctx.rooms.length, "notice"),
    posters: ctx && plural(posterPages(ctx).length, "poster"),
  };
  return (
    <div className="section">
      <div className="section-head">
        <div>
          <h3>Print</h3>
          <p className="hint">The pages open in the browser's print dialog, where they can also be saved as a PDF. The exam day is saved too.</p>
        </div>
      </div>
      <div className="print-cards">
        {PRINTS.map((p) => (
          <div className="print-card" key={p.kind}>
            <h4>{p.title} {ctx && <span className="badge neutral">{amount[p.kind]}</span>}</h4>
            <p className="muted">{p.about}</p>
            {p.kind === "posters" && ctx?.rooms.map((room) => (
              <div className="arrow-row" key={room.name}>
                <span>{roomTitle(room.name)}</span>
                <span role="group" aria-label={`Arrow to ${roomTitle(room.name)}`}>
                  {ARROWS.map(([to, name]) => (
                    <button key={to} type="button" title={name} aria-label={name} aria-pressed={(arrows[room.name] || "right") === to}
                      onClick={() => onArrow(room.name, to)}><Arrow to={to} /></button>
                  ))}
                </span>
              </div>
            ))}
            <button className="primary" disabled={!ctx || Boolean(busy)} onClick={() => onPrint(p.kind)}>
              {busy === p.kind ? "Preparing…" : `Print ${p.title.toLowerCase()}`}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Arrow({ to }) {
  const turn = ARROWS.find(([direction]) => direction === to)[2];
  return (
    <svg className="arrow" viewBox="0 0 100 100" aria-hidden="true"><path transform={`rotate(${turn} 50 50)`} d="M4 38h46V12l46 38-46 38V62H4z" /></svg>
  );
}

// ------------------------------------------------------------------ on paper

/**
 * The pages of one kind, kept outside the portal's own page and shown only on paper (see "printed
 * pages" in styles.css). The print dialog opens as soon as the logo is there; `onDone` follows it.
 */
export function PrintSheets({ kind, ctx, arrows, onDone }) {
  const root = useRef(null);
  const { title, page } = PRINTS.find((p) => p.kind === kind);

  useEffect(() => {
    let left = false;
    const portalTitle = document.title;
    document.title = `${title} ${dmy(ctx.date)} Shift-${ctx.shift}`; // the file name offered by "Save as PDF"
    window.addEventListener("afterprint", onDone);
    const pictures = [...root.current.querySelectorAll("img")].map((img) => img.decode().catch(() => {}));
    Promise.all(pictures).then(() => { if (!left) window.print(); });
    return () => {
      left = true;
      document.title = portalTitle;
      window.removeEventListener("afterprint", onDone);
    };
  }, []);

  return createPortal(
    <div className="print-root" ref={root} style={{ fontFamily: FONT }}>
      {/* The paper has no margin of its own: the browser would print the portal's address, the date and page numbers in it. */}
      <style>{`@page { size: ${page}; margin: 0; }`}</style>
      {kind === "slips" && slipSheets(ctx).map((sheet, i) => <SlipSheet key={i} ctx={ctx} {...sheet} />)}
      {kind === "notices" && ctx.rooms.map((room) => <DoorNotice key={room.name} ctx={ctx} room={room} />)}
      {kind === "posters" && posterPages(ctx).map((poster, i) => <Poster key={i} ctx={ctx} arrows={arrows} {...poster} />)}
    </div>,
    document.body,
  );
}

const SLIP_WIDTH = 58; // mm for the text of a slip

function SlipSheet({ ctx, room, slips }) {
  const { settings, logo } = useBrand();
  const name = roomTitle(room.name);
  // The short name of the college stands between the logo (12 mm at most) and the room; a long room name takes its place.
  const beside = SLIP_WIDTH - (logo ? 13.5 : 0);
  const left = beside - 1.5 - lengthOf(settings.shortName, 7.5, "normal");
  const withCollege = linesOf(pieces(name), left, 8.5) <= 2;
  const nameSize = fit(name, withCollege ? left : beside, 8.5, 2);
  return (
    <section className="print-page slip-sheet">
      {slips.map(({ seat, roll, group: g }) => (
        <article className="slip" key={seat}>
          <header>
            {logo && <img src={logo} alt="" />}
            {withCollege && <span>{settings.shortName}</span>}
            <strong style={{ fontSize: `${nameSize}pt` }}>{name}</strong>
          </header>
          <div className="slip-numbers">
            <div><small>Roll No.</small><strong style={{ fontSize: `${fit(roll, 40, 17)}pt` }}>{roll}</strong></div>
            <div className="slip-seat"><small>Seat No.</small><strong>{seat}</strong></div>
          </div>
          <p style={{ fontSize: `${fit(`${g.abbr} (${g.paperCode}) ${g.name}`, SLIP_WIDTH, 7.5, 3, "normal")}pt` }}>
            <strong>{g.abbr} ({g.paperCode})</strong> {g.name}
          </p>
          <footer><span>{examLabel(g)}</span><span>{dmy(ctx.date)} · Shift {ctx.shift}</span></footer>
        </article>
      ))}
    </section>
  );
}

const Rolls = ({ range }) => rollParts(range).map((part) => <Fragment key={part}><span className="roll-part">{part}</span> </Fragment>);

function Letterhead({ ctx, children }) {
  const { settings, logo } = useBrand();
  return (
    <header className="print-head">
      {logo && <img src={logo} alt="" />}
      <div>
        <strong>{fullName(settings)}</strong>
        <span>Examination Centre {settings.centre} · Theory Examination {ctx.session} {ctx.year}</span>
      </div>
      {children}
    </header>
  );
}

function DoorNotice({ ctx, room }) {
  const name = roomTitle(room.name);
  const { size, text, crowded, over } = noticeSizes(room);
  const { exam, rolls, count } = noticeTable(room.groups, text);
  return (
    <section className={`print-page notice ${crowded ? "crowded" : ""}`}>
      <Letterhead ctx={ctx} />
      <h1 style={{ fontSize: `${size}pt` }}>{name}</h1>
      <dl>
        <div><dt>Date</dt><dd>{dmy(ctx.date)}</dd></div>
        <div><dt>Shift</dt><dd>{ctx.shift}</dd></div>
        <div><dt>Time</dt><dd>{clock(ctx.start)} – {clock(ctx.end)}</dd></div>
      </dl>
      <table style={{ fontSize: `${text}pt` }}>
        <colgroup>
          <col style={{ width: `${exam}mm` }} /><col /><col style={{ width: `${rolls}mm` }} /><col style={{ width: `${count}mm` }} />
        </colgroup>
        <thead>
          {over && <tr><th colSpan={4}>{name} · {dmy(ctx.date)} · Shift {ctx.shift}</th></tr>}
          <tr><th>Examination</th><th>Subject</th><th>Roll numbers</th><th>Students</th></tr>
        </thead>
        <tbody>
          {room.groups.map(({ group: g, rolls: students, rollRange }) => (
            <tr key={g.index}>
              <td className="exam">{examLines(g)[0]}<br />{examLines(g)[1]}</td>
              <td><strong>{g.abbr} ({g.paperCode})</strong><br />{g.name}</td>
              <td className="rolls"><Rolls range={rollRange} /></td>
              <td className="count">{students.length}</td>
            </tr>
          ))}
          <tr className="total"><td colSpan={3}>Total students in this room</td><td className="count">{room.count}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

function Poster({ ctx, arrows, exam, rooms, page, pages }) {
  return (
    <section className="print-page poster">
      <Letterhead ctx={ctx}>
        <p>{dmy(ctx.date)} · Shift {ctx.shift}<br />{clock(ctx.start)} – {clock(ctx.end)}{pages > 1 && <><br />Poster {page} of {pages}</>}</p>
      </Letterhead>
      <h1 style={{ fontSize: `${fit(exam, 270, 92)}pt` }}>{exam}</h1>
      {rooms.map((room) => (
        <div className="poster-room" key={room.name}>
          <Arrow to={arrows[room.name] || "right"} />
          <strong style={{ fontSize: `${fitRoom(roomTitle(room.name), 118, 46, 29)}pt` }}>{roomTitle(room.name)}</strong>
          <ul style={{ fontSize: `${room.size}pt` }}>
            {room.groups.map(({ group: g, rollRange }) => (
              <li key={g.index}><strong>{g.branch} {g.scheme} · {g.abbr}</strong><br /><Rolls range={rollRange} /></li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
