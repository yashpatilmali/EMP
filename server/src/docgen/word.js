// SP, CP, Daily Student Attendance Report and Duty Details .docx generation from the sample templates.

import { SEAT_COLUMNS, examLabel, examLines, firstSeats, subjectKey } from "../../../shared/planner.js";
import { brandHeading, brandProperties } from "./brand.js";
import {
  GREY_SHADING, NO_SHADING, W, all, breakPageBefore, cellWidth, cells, clock, dateDash, dateSlash, kids, mergeStates,
  openTemplate, paragraphText, readXml, regrid, replaceInCell, replaceRows, replaceText, rows, setCell, setCellWidth,
  setParagraph, setShading, setVmerge, toBuffer, two, writeXml,
} from "./xml.js";

const DOC = "word/document.xml";

async function load(name, brand) {
  const zip = await openTemplate(name);
  await brandProperties(zip, brand);
  const doc = await readXml(zip, DOC);
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  return { zip, doc, body, tbl: kids(body, "tbl")[0] };
}

async function finish({ zip, doc }) {
  writeXml(zip, DOC, doc);
  return toBuffer(zip);
}

/** "SUMMER" / "2026" in a heading cell -> this exam's session and year. */
function session(tc, ctx) {
  replaceInCell(tc, /SUMMER|WINTER/g, ctx.session.toUpperCase());
  replaceInCell(tc, /\b20\d\d\b/g, ctx.year);
}

/** Put the signatory name on the line above its designation. */
function signatures(tc, ctx) {
  const paras = kids(tc, "p");
  paras.forEach((p, i) => {
    const text = paragraphText(p).trim();
    if (i && text === "Chief Invigilator") setParagraph(paras[i - 1], ctx.chief);
    else if (i && text === "Officer In-Charge") setParagraph(paras[i - 1], ctx.officer);
  });
}

/**
 * Clone one table row per item. `mergeCols` maps cell index -> key function;
 * consecutive equal keys are merged vertically like the sample. Later rows
 * keep the template's second-row height; merged cells come from the first
 * row (start of a merge) or the second row (continuation).
 */
function groupRows(protoFirst, protoNext, items, mergeCols, fill) {
  const states = Object.fromEntries(
    Object.entries(mergeCols).map(([i, key]) => [i, mergeStates(items.map(key))]),
  );
  return items.map((item, n) => {
    const tr = (n === 0 ? protoFirst : protoNext).cloneNode(true);
    const tcs = cells(tr);
    const st = {};
    for (const [i, list] of Object.entries(states)) {
      st[i] = list[n];
      const source = list[n] === "continue" ? protoNext : protoFirst;
      const cell = cells(source)[i].cloneNode(true);
      tr.replaceChild(cell, tcs[i]);
      tcs[i] = cell;
      setVmerge(cell, list[n]);
    }
    fill(tcs, item, st);
    return tr;
  });
}

function setUnlessContinued(tc, state, value) {
  if (state !== "continue") setCell(tc, value);
}

function fillSubject(tcs, g, st) {
  setUnlessContinued(tcs[1], st[1], g.abbr);
  setUnlessContinued(tcs[2], st[2], g.paperCode);
  setUnlessContinued(tcs[3], st[3], g.branch);
  setUnlessContinued(tcs[3], st[3], g.code);
}

/** "BE (SEM-I, II)" style summary of the exams on this day. */
function examSummary(groups) {
  const byDegree = new Map();
  for (const g of groups) {
    if (!byDegree.has(g.degree)) byDegree.set(g.degree, []);
    const sems = byDegree.get(g.degree);
    if (!sems.includes(g.sem)) sems.push(g.sem);
  }
  return [...byDegree].map(([d, s]) => `${d} (SEM-${s.join(", ")})`).join(", ");
}

// ------------------------------------------------------------------ SP

function fillSpTable(tbl, ctx, room) {
  const rs = rows(tbl);
  session(cells(rs[2])[0], ctx);
  brandHeading(rs.slice(0, 3), ctx.brand);

  const head = cells(rs[3]);
  setCell(head[0], `DATE: ${dateDash(ctx.date)}`);
  setCell(head[1], `TIME: ${clock(ctx.start, { pad: true })} - ${clock(ctx.end, { pad: true })}`);
  setCell(head[2], `SHIFT : ${ctx.shift}`);
  setCell(head[3], `CLASS ROOM: ${room.name}`);

  const subject = (rg) => subjectKey(rg.group);
  replaceRows(tbl, rs.slice(5, 7), groupRows(rs[5], rs[6], room.groups, { 1: subject, 2: subject, 3: subject },
    (tcs, rg, st) => {
      setCell(tcs[0], examLabel(rg.group));
      fillSubject(tcs, rg.group, st);
      setCell(tcs[4], rg.rollRange);
      setCell(tcs[5], String(rg.rolls.length));
    }));

  setCell(cells(rs[7])[1], String(room.count));

  // Seat grid: one Seat No + Roll No pair per column of the room, column 1 (left) farthest from the
  // entry, which the template's "←ENTRY" marks on the right; seats are numbered down each column in
  // turn, empty seats are grey, and so is the space below a shorter column.
  const proto = room.cols === SEAT_COLUMNS ? rs[9] : seatRow(rs[9], room.cols);
  const first = firstSeats(room.benches);
  const seatTrs = [];
  for (let r = 0; r < room.rows; r++) {
    const tr = proto.cloneNode(true);
    const tcs = cells(tr);
    for (let c = 0; c < room.cols; c++) {
      const bench = r < room.benches[c];
      const roll = bench ? room.seats[c][r] : null;
      setCell(tcs[2 * c], bench ? String(first[c] + r) : "");
      setCell(tcs[2 * c + 1], roll || "");
      setShading(tcs[2 * c + 1], roll ? NO_SHADING : GREY_SHADING);
      if (!bench) setShading(tcs[2 * c], GREY_SHADING);
    }
    seatTrs.push(tr);
  }
  replaceRows(tbl, rs.slice(9), seatTrs);
  if (room.cols !== SEAT_COLUMNS) regrid(tbl);
}

/**
 * The template's seat row (5 pairs) re-cut into `cols` pairs of equal width
 * over the same table width; roll numbers get a smaller font when their
 * cells are narrower than the template's.
 */
function seatRow(protoRow, cols) {
  const tr = protoRow.cloneNode(true);
  const tcs = cells(tr);
  const width = tcs.reduce((w, tc) => w + cellWidth(tc), 0);
  const [seat0, roll0] = [cellWidth(tcs[0]), cellWidth(tcs[1])];
  const pair = Math.floor(width / cols);
  const seatW = Math.max(450, Math.round((pair * seat0) / (seat0 + roll0)));
  for (const tc of tcs) tr.removeChild(tc);
  for (let c = 0; c < cols; c++) {
    const last = c === cols - 1;
    const seat = tcs[0].cloneNode(true);
    const roll = tcs[last ? tcs.length - 1 : 1].cloneNode(true); // the last cell has the right border
    setCellWidth(seat, seatW);
    setCellWidth(roll, (last ? width - pair * (cols - 1) : pair) - seatW);
    tr.appendChild(seat);
    tr.appendChild(roll);
  }
  const scale = (pair - seatW) / roll0;
  if (scale < 1) {
    for (const sz of [...all(tr, "sz"), ...all(tr, "szCs")]) {
      sz.setAttributeNS(W, "w:val", String(Math.max(12, Math.floor(Number(sz.getAttribute("w:val")) * scale))));
    }
  }
  return tr;
}

export async function buildSp(ctx) {
  const t = await load("sp.docx", ctx.brand);
  const leadP = t.tbl.previousSibling;
  let anchor = t.tbl;
  const insertAfter = (node) => {
    t.body.insertBefore(node, anchor.nextSibling);
    anchor = node;
  };
  ctx.rooms.forEach((room, i) => {
    const tbl = t.tbl.cloneNode(true);
    fillSpTable(tbl, ctx, room);
    if (i) {
      // Each room starts on a new page, exactly like the first one.
      const p = leadP.cloneNode(true);
      breakPageBefore(p);
      insertAfter(p);
    }
    insertAfter(tbl);
  });
  t.body.removeChild(t.tbl);
  return finish(t);
}

// ------------------------------------------------------------------ CP

export async function buildCp(ctx) {
  const t = await load("cp.docx", ctx.brand);
  const rs = rows(t.tbl);

  session(cells(rs[0])[0], ctx);
  brandHeading(rs.slice(0, 1), ctx.brand);
  const head = cells(rs[1]);
  setCell(head[0], `DATE: ${dateDash(ctx.date)}`);
  setCell(head[1], `TIME: ${clock(ctx.start, { pad: true })} TO ${clock(ctx.end, { pad: true })}`);
  setCell(head[2], `SHIFT - ${ctx.shift}`);

  const items = ctx.rooms.flatMap((room, r) => room.groups.map((rg) => ({ r, room, rg })));
  const subject = (it) => `${it.r}|${subjectKey(it.rg.group)}`; // merge only inside a room
  const roomKey = (it) => String(it.r);
  replaceRows(t.tbl, rs.slice(3, 5), groupRows(rs[3], rs[4], items,
    { 1: subject, 2: subject, 3: subject, 6: roomKey, 7: roomKey },
    (tcs, { room, rg }, st) => {
      setCell(tcs[0], examLines(rg.group));
      fillSubject(tcs, rg.group, st);
      setCell(tcs[4], rg.rollRange);
      setCell(tcs[5], String(rg.rolls.length));
      setUnlessContinued(tcs[6], st[6], room.name);
      setUnlessContinued(tcs[7], st[7], String(room.count));
    }));

  const total = cells(rs[5]);
  setCell(total[1], `${ctx.rooms.length}R`);
  setCell(total[2], String(ctx.total));

  for (const tc of cells(rs[6])) signatures(tc, ctx);
  return finish(t);
}

// ------------------------------------------------------------------ Daily Student Attendance Report

function counts(g) {
  const provided = g.rolls.length;
  const absent = g.absent.length;
  const present = provided - absent;
  return g.type === "REG"
    ? [provided, 0, present, 0, absent, 0]
    : [0, provided, 0, present, 0, absent];
}

export async function buildDailyReport(ctx) {
  const t = await load("daily_report.docx", ctx.brand);
  const rs = rows(t.tbl);

  // The sample is headed "DAILY EXAM REPORT"; the report is the daily student attendance report.
  for (const p of all(rs[0], "p")) replaceText(p, /DAILY EXAM REPORT/, "DAILY STUDENT ATTENDANCE REPORT");
  session(cells(rs[0])[0], ctx);
  brandHeading(rs.slice(0, 1), ctx.brand);
  const head = cells(rs[1]);
  setCell(head[0], `Date : ${dateSlash(ctx.date)}`);
  setCell(head[1], `Time: ${clock(ctx.start)} – ${clock(ctx.end)}`);
  setCell(head[2], `Shift: ${ctx.shift}`);
  setCell(cells(rs[2])[4], `Number Of Students = ${ctx.total}`);

  const subject = (g) => subjectKey(g);
  const merge = { 1: subject, 2: subject, 3: subject };

  replaceRows(t.tbl, rs.slice(5, 7), groupRows(rs[5], rs[6], ctx.groups, merge, (tcs, g, st) => {
    setCell(tcs[0], examLines(g));
    fillSubject(tcs, g, st);
    counts(g).forEach((n, i) => setCell(tcs[4 + i], two(n)));
  }));

  const sums = [0, 0, 0, 0, 0, 0];
  for (const g of ctx.groups) counts(g).forEach((n, i) => { sums[i] += n; });
  sums.forEach((n, i) => setCell(cells(rs[7])[1 + i], two(n)));

  replaceRows(t.tbl, rs.slice(11, 13), groupRows(rs[11], rs[12], ctx.groups, merge, (tcs, g, st) => {
    setCell(tcs[0], examLines(g));
    fillSubject(tcs, g, st);
    setCell(tcs[4], g.absent.length ? g.absent.map((a) => a.roll) : ["NIL"]);
    setCell(tcs[5], g.absent.length ? g.absent.map((a) => a.name) : ["-"]);
  }));

  for (const tc of cells(rs[13])) signatures(tc, ctx);
  return finish(t);
}

// ------------------------------------------------------------------ Duty Details

export async function buildDutyDetails(ctx) {
  const t = await load("duty_details.docx", ctx.brand);
  const rs = rows(t.tbl);

  session(cells(rs[2])[0], ctx);
  brandHeading(rs.slice(0, 4), ctx.brand);
  const head = cells(rs[4]);
  setCell(head[0], `Date: ${dateSlash(ctx.date)}`);
  setCell(head[1], `Time: ${clock(ctx.start)} - ${clock(ctx.end)}`);
  setCell(head[2], `Shift: ${ctx.shift}`);

  const info = cells(rs[5]);
  setCell(info[0], `Exam: ${examSummary(ctx.groups)}`);
  setCell(info[1], `Provided Students: ${ctx.total}`);
  setCell(info[2], `Rooms: ${two(ctx.rooms.length)}`);

  const dutyRows = [];
  for (const room of ctx.rooms) {
    for (const inv of room.invigilators) {
      const tr = rs[7].cloneNode(true);
      const tcs = cells(tr);
      setCell(tcs[0], String(dutyRows.length + 1));
      setCell(tcs[1], inv.name);
      setCell(tcs[2], inv.inLieu);
      setCell(tcs[3], room.name);
      setCell(tcs[4], inv.remarks);
      dutyRows.push(tr);
    }
  }
  replaceRows(t.tbl, [rs[7]], dutyRows);

  const reliever = cells(rs[8]);
  setCell(reliever[1], `RELIEVER(S): ${two(ctx.relievers.length)}`);
  setCell(reliever[2], ctx.relievers.length ? ctx.relievers : [""]);

  for (const tc of cells(rs[9])) signatures(tc, ctx);
  return finish(t);
}
