// Invigilator duty documents, prepared before the exam days: the appointment
// letters, one page per invigilator, and the date-wise duty sign sheet, filled
// into copies of the sample files.

import { brandLetter, brandProperties } from "./brand.js";
import {
  W, all, breakPageBefore, cellWidth, cells, dateSlash, kid, kids, openTemplate, paragraphText, readXml, regrid,
  replaceRows, replaceText, rows, setCell, setCellWidth, setParagraph, toBuffer, two, writeXml,
} from "./xml.js";

const DOC = "word/document.xml";
const NUMBERING = "word/numbering.xml";
const SESSION_RE = /(Summer|Winter)\s*\d{4}/i;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const weekday = (iso) => WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];

/** "09:00" -> "9 AM", "12:00" -> "12 Noon", "14:30" -> "2:30 PM" */
export function hourText(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  if (h === 12 && m === 0) return "12 Noon";
  return `${h % 12 || 12}${m ? `:${two(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** Salutation from the title typed with the name; "Sir/Madam" when there is none. */
function salutation(name) {
  if (/^(mr|shri)\b/i.test(name)) return "Sir";
  if (/^(mrs|ms|miss|smt|kum)\b/i.test(name)) return "Madam";
  return "Sir/Madam";
}

async function load(name, brand) {
  const zip = await openTemplate(name);
  await brandProperties(zip, brand);
  const doc = await readXml(zip, DOC);
  const body = doc.getElementsByTagNameNS(W, "body")[0];
  const blocks = [];
  for (let n = body.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && n.localName !== "sectPr") blocks.push(n);
  }
  return { zip, doc, body, blocks, sectPr: kid(body, "sectPr") };
}

/**
 * Numbered lists in a copied page would continue the previous page's numbers
 * (12, 13, …); give the copy its own list instances that start again at 1.
 */
function restartLists(numbering, nodes) {
  const root = numbering.documentElement;
  const nums = kids(root, "num");
  let next = Math.max(0, ...nums.map((n) => Number(n.getAttribute("w:numId")))) + 1;
  const fresh = new Map();
  for (const node of nodes) {
    for (const numId of all(node, "numId")) {
      const old = numId.getAttribute("w:val");
      const source = nums.find((n) => n.getAttribute("w:numId") === old);
      if (!source) continue;
      if (!fresh.has(old)) {
        const num = numbering.createElementNS(W, "w:num");
        num.setAttributeNS(W, "w:numId", String(next));
        const abs = numbering.createElementNS(W, "w:abstractNumId");
        abs.setAttributeNS(W, "w:val", kid(source, "abstractNumId").getAttribute("w:val"));
        num.appendChild(abs);
        const override = numbering.createElementNS(W, "w:lvlOverride");
        override.setAttributeNS(W, "w:ilvl", "0");
        const start = numbering.createElementNS(W, "w:startOverride");
        start.setAttributeNS(W, "w:val", "1");
        override.appendChild(start);
        num.appendChild(override);
        root.appendChild(num);
        fresh.set(old, String(next++));
      }
      numId.setAttributeNS(W, "w:val", fresh.get(old));
    }
  }
}

/** One copy of `proto` (paragraphs and tables) per invigilator, each starting on a new page. */
async function perPerson(t, proto, people, fill) {
  const numbering = t.zip.file(NUMBERING) ? await readXml(t.zip, NUMBERING) : null;
  for (const n of t.blocks) t.body.removeChild(n);
  people.forEach((person, i) => {
    const nodes = proto.map((n) => n.cloneNode(true));
    fill(nodes, person);
    if (i) {
      breakPageBefore(nodes[0]);
      if (numbering) restartLists(numbering, nodes);
    }
    for (const n of nodes) t.body.insertBefore(n, t.sectPr);
  });
  writeXml(t.zip, DOC, t.doc);
  if (numbering) writeXml(t.zip, NUMBERING, numbering);
  return toBuffer(t.zip);
}

const paragraphs = (nodes) => nodes.filter((n) => n.localName === "p");
const findP = (nodes, test) => paragraphs(nodes).find((p) => test(paragraphText(p).trim()));
const dayText = (iso) => `${dateSlash(iso)} ${weekday(iso)}`;

// ------------------------------------------------------------------ appointment letter

/** One column per shift: "Shift I :  9 AM to 12 Noon" over the dates of that shift. */
function fillShiftTable(tbl, shifts, duties) {
  const [head, dates] = rows(tbl);
  const dateProto = kids(cells(dates)[0], "p")[1]; // centred, bold date line
  if (cells(head).length !== shifts.length) {
    for (const tr of [head, dates]) {
      const tcs = cells(tr);
      const width = tcs.reduce((w, tc) => w + cellWidth(tc), 0);
      const each = Math.floor(width / shifts.length);
      for (const tc of tcs) tr.removeChild(tc);
      shifts.forEach((_, i) => {
        const tc = tcs[Math.min(i, tcs.length - 1)].cloneNode(true);
        setCellWidth(tc, i === shifts.length - 1 ? width - each * (shifts.length - 1) : each);
        tr.appendChild(tc);
      });
    }
    regrid(tbl);
  }
  shifts.forEach((s, i) => {
    const timing = s.start && s.end ? `${hourText(s.start)} to ${hourText(s.end)}` : "";
    setParagraph(kids(cells(head)[i], "p")[0], `Shift ${s.name} :     ${timing}`);
    const tc = cells(dates)[i];
    for (const p of kids(tc, "p").slice(1)) tc.removeChild(p); // keep the "Date (s):" label
    const list = duties.filter((d) => d.shift === s.name).map((d) => dayText(d.date));
    for (const text of list.length ? list : [""]) {
      const p = dateProto.cloneNode(true);
      setParagraph(p, text);
      tc.appendChild(p);
    }
  });
}

/**
 * ctx = { session, year, officer, brand, shifts: [{name, start, end}],
 *         people: [{name, department, duties: [{date, shift}]}] }
 */
export async function buildDutyLetters(ctx) {
  const t = await load("duty_letter.docx", ctx.brand);
  brandLetter(paragraphs(t.blocks), ctx.brand);
  return perPerson(t, t.blocks, ctx.people, (nodes, person) => {
    const to = paragraphs(nodes).findIndex((p) => paragraphText(p).trim() === "To,");
    setParagraph(paragraphs(nodes)[to + 1], `         ${person.name}`);
    setParagraph(findP(nodes, (x) => x.startsWith("Department of")), person.department ? `Department of ${person.department}` : "");
    setParagraph(findP(nodes, (x) => x.startsWith("Dear ")), `Dear ${salutation(person.name)},`);
    replaceText(findP(nodes, (x) => SESSION_RE.test(x)), SESSION_RE, `${ctx.session} ${ctx.year}`);
    fillShiftTable(nodes.find((n) => n.localName === "tbl"), ctx.shifts, person.duties);
    const sign = paragraphs(nodes).findIndex((p) => paragraphText(p).trim().startsWith("Officer In Charge"));
    setParagraph(paragraphs(nodes)[sign - 1], ctx.officer);
  });
}

// ------------------------------------------------------------------ duty sign sheet

/**
 * Invigilators a row can list and still fit on one A4 page below the heading, each name
 * with a blank line above it. Such a row is kept on one page; a longer one would not fit
 * on a page of its own either, so it runs on to the next page from where it starts.
 */
const ONE_PAGE = 12;

function setRowProp(tr, local, attrs = {}) {
  let trPr = kid(tr, "trPr");
  if (!trPr) {
    trPr = tr.ownerDocument.createElementNS(W, "w:trPr");
    tr.insertBefore(trPr, tr.firstChild);
  }
  let el = kid(trPr, local);
  if (!el) el = trPr.appendChild(tr.ownerDocument.createElementNS(W, `w:${local}`));
  for (const [k, v] of Object.entries(attrs)) el.setAttributeNS(W, `w:${k}`, v);
}

/** The invigilators of each date and shift, in date order and then shift order. */
function slots(ctx) {
  const order = (shift) => ctx.shifts.findIndex((s) => s.name === shift);
  const byKey = new Map();
  for (const person of ctx.people) {
    for (const d of person.duties) {
      const key = `${d.date} ${d.shift}`;
      if (!byKey.has(key)) byKey.set(key, { date: d.date, shift: d.shift, names: [] });
      byKey.get(key).names.push(person.name);
    }
  }
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date) || order(a.shift) - order(b.shift));
}

/**
 * The "Dear Sir/Madam" notice, then one table, date-wise: a row for each date and shift
 * with all its invigilators, a blank line above each name and below the last for the
 * signatures, and the Officer In Charge's signature at the end. Word carries the table on
 * to the next page when a page is full, with the heading row repeated.
 */
export async function buildDutySignSheets(ctx) {
  const t = await load("duty_sign.docx", ctx.brand);
  brandLetter(paragraphs(t.blocks), ctx.brand);
  replaceText(findP(t.blocks, (x) => SESSION_RE.test(x)), SESSION_RE, `${ctx.session} ${ctx.year}`);
  const sign = paragraphs(t.blocks).findIndex((p) => paragraphText(p).trim().startsWith("Officer In Charge"));
  replaceText(paragraphs(t.blocks)[sign - 1], /.+/, ctx.officer); // keeps the sample's leading tab

  const tbl = t.blocks.find((n) => n.localName === "tbl");
  const rs = rows(tbl);
  setRowProp(rs[0], "tblHeader"); // repeat the heading on each page
  const proto = rs[1];
  const [blank, line] = kids(cells(proto)[3], "p");
  replaceRows(tbl, rs.slice(1), slots(ctx).map((slot, k) => {
    const tr = proto.cloneNode(true);
    const tcs = cells(tr);
    setCell(tcs[0], two(k + 1));
    setCell(tcs[1], dayText(slot.date));
    setCell(tcs[2], slot.shift);
    for (const p of kids(tcs[3], "p")) tcs[3].removeChild(p);
    for (const name of slot.names) {
      const p = line.cloneNode(true);
      setParagraph(p, name);
      tcs[3].appendChild(blank.cloneNode(true));
      tcs[3].appendChild(p);
    }
    tcs[3].appendChild(blank.cloneNode(true));
    if (slot.names.length <= ONE_PAGE) setRowProp(tr, "cantSplit"); // a date and shift is not split between two pages
    return tr;
  }));
  writeXml(t.zip, DOC, t.doc);
  return toBuffer(t.zip);
}
