// Form-C workbook: for each room one Form-C – two sheets, the परिशिष्ट-क diary and the
// answer-book details – per course and scheme (BE CBCS, BE NEP, MBA CBCS, MBA NEW…) and
// per 40 roll numbers.
//
// The template's spreadsheet XML is edited directly so every style, merge,
// print setting and printer setup of the sample is kept untouched.

import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { brandFormC, brandProperties } from "./brand.js";
import { clock, dateDash, openTemplate, readXml, toBuffer, writeXml } from "./xml.js";

const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const VT = "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes";
const WORKSHEET_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet";
const WORKSHEET_CT = "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";

const FIRST_ROW = 8; // first data row of the परिशिष्ट-क table
const DIARY_ROWS = 40; // data rows 8..47 of the template: a Form-C never has more
const GROUP_GAP = 1; // blank row between two subjects
const LABEL_ROWS = 5; // a subject's merged label (exam, scheme, paper code, subject, code) takes 5 rows at least
const ANSWER_ROWS = 5; // subject rows 5..9 of the answer-book sheet
const ANSWER_TOP = 5;
// Page margins (inches) of the 08-10-2026 Form-C's diary sheet: with the sample's (0.75 in at top and
// bottom) the signature lines below the 40 rows do not fit on the Legal page and are printed on the next one.
const DIARY_MARGINS = { left: "0.47244094488188981", right: "0.39370078740157483", top: "0.23622047244094491",
  bottom: "0.23622047244094491", header: "0.23622047244094491", footer: "0" };
// The university's name is misspelt "अमारावती" in the sample; the 08-10-2026 Form-C has it right.
const NAME_FIXES = [["अमारावती", "अमरावती"]];

// ------------------------------------------------------------------ cell refs

const colNum = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function colName(n) {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
function parseRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  return { col: colNum(m[1]), row: Number(m[2]) };
}

const elems = (el, local) => Array.from(el.getElementsByTagNameNS(S, local));
const first = (el, local) => elems(el, local)[0] || null;

// ------------------------------------------------------------------ sheet

class Sheet {
  constructor(xml, strings) {
    this.doc = new DOMParser().parseFromString(xml, "text/xml");
    this.strings = strings;
    this.data = first(this.doc, "sheetData");
    this.merges = first(this.doc, "mergeCells");
  }

  row(r) {
    return elems(this.data, "row").find((el) => Number(el.getAttribute("r")) === r) || null;
  }

  cell(ref) {
    const { col, row: r } = parseRef(ref);
    const row = this.row(r);
    if (!row) throw new Error(`Template row ${r} missing`);
    const cells = elems(row, "c");
    const found = cells.find((c) => c.getAttribute("r") === ref);
    if (found) return found;
    const c = this.doc.createElementNS(S, "c");
    c.setAttribute("r", ref);
    const after = cells.find((x) => parseRef(x.getAttribute("r")).col > col);
    row.insertBefore(c, after || null);
    return c;
  }

  style(ref) {
    return this.cell(ref).getAttribute("s");
  }

  set(ref, value, style) {
    const c = this.cell(ref);
    for (const child of Array.from(c.childNodes)) c.removeChild(child);
    c.removeAttribute("t");
    if (style !== undefined) c.setAttribute("s", style);
    if (value === null || value === undefined || value === "") return;
    const v = this.doc.createElementNS(S, "v");
    if (typeof value === "number") {
      v.appendChild(this.doc.createTextNode(String(value)));
    } else {
      c.setAttribute("t", "s");
      v.appendChild(this.doc.createTextNode(String(this.strings.index(value))));
    }
    c.appendChild(v);
  }

  mergeList() {
    return elems(this.merges, "mergeCell");
  }

  addMerge(ref) {
    const m = this.doc.createElementNS(S, "mergeCell");
    m.setAttribute("ref", ref);
    this.merges.appendChild(m);
    this.merges.setAttribute("count", String(this.mergeList().length));
  }

  removeMerge(m) {
    this.merges.removeChild(m);
    this.merges.setAttribute("count", String(this.mergeList().length));
  }

  xml() {
    return new XMLSerializer().serializeToString(this.doc);
  }
}

/** The workbook's shared-strings table (new strings are appended). */
class Strings {
  constructor(doc) {
    this.doc = doc;
    this.sst = first(doc, "sst");
    this.map = new Map();
    elems(this.sst, "si").forEach((si, i) => {
      const t = elems(si, "t");
      if (t.length === 1 && !first(si, "r") && !this.map.has(t[0].textContent)) this.map.set(t[0].textContent, i);
    });
    this.size = elems(this.sst, "si").length;
  }

  index(text) {
    if (!this.map.has(text)) {
      const si = this.doc.createElementNS(S, "si");
      const t = this.doc.createElementNS(S, "t");
      if (/^\s|\s$|\n/.test(text)) t.setAttribute("xml:space", "preserve");
      t.appendChild(this.doc.createTextNode(text));
      si.appendChild(t);
      this.sst.appendChild(si);
      this.map.set(text, this.size++);
    }
    return this.map.get(text);
  }

  finish(totalRefs) {
    this.sst.setAttribute("uniqueCount", String(this.size));
    this.sst.setAttribute("count", String(totalRefs));
  }
}

// ------------------------------------------------------------------ forms

/**
 * The Form-Cs of a room: one or more for each course and scheme (BE CBCS, BE NEP, MBA CBCS,
 * MBA NEW… – the semesters of one course and scheme share them), each holding at most 40 diary rows and
 * 5 subjects. Subjects follow one another with one blank row between them; a subject that
 * does not fit carries on, with its label again, in the next Form-C.
 * Returns [[{ group, rolls, row, rows }]]: the subjects of each Form-C and their diary rows.
 */
export function formsOf(room) {
  const forms = [];
  const kind = (g) => `${g.degree}|${g.scheme}`;
  for (const k of new Set(room.groups.map((rg) => kind(rg.group)))) {
    let form = [];
    let used = 0;
    forms.push(form);
    for (const rg of room.groups.filter((x) => kind(x.group) === k)) {
      let left = rg.rolls;
      while (left.length) {
        const start = used + (form.length ? GROUP_GAP : 0);
        if (form.length >= ANSWER_ROWS || DIARY_ROWS - start < LABEL_ROWS) {
          form = [];
          used = 0;
          forms.push(form);
          continue;
        }
        const take = Math.min(left.length, DIARY_ROWS - start);
        const rows = Math.max(take, LABEL_ROWS);
        form.push({ group: rg.group, rolls: left.slice(0, take), row: FIRST_ROW + start, rows });
        used = start + rows;
        left = left.slice(take);
      }
    }
  }
  return forms;
}
const examText = (g) => `${g.degree} SEM ${g.sem}\n(${g.branch} ${g.scheme})`; // BE SEM VIII (CBCS MECH), as in the 08-10-2026 Form-C
const subjectText = (g) => [g.abbr, g.paperCode, g.code].filter(Boolean).join(" "); // AI 8ME03 17835

// ------------------------------------------------------------------ diary

function fillDiary(sheet, ctx, room, form) {
  const margins = first(sheet.doc, "pageMargins");
  for (const [side, inches] of Object.entries(DIARY_MARGINS)) margins.setAttribute(side, inches);
  sheet.set("B5", `दिनांक: ${dateDash(ctx.date)}`);
  sheet.set("E5", `${ctx.session} ${ctx.year}`);
  sheet.set("J5", `वेळ: ${clock(ctx.start, { ampm: false })}  - ${clock(ctx.end, { ampm: false })} `);
  sheet.set("AD5", `खोली क्रमांक : ${room.name}`);

  const labelStyle = sheet.style("B8");
  for (let r = FIRST_ROW; r < FIRST_ROW + DIARY_ROWS; r++) {
    for (const col of ["B", "C", "D", "E"]) sheet.set(`${col}${r}`, null);
  }

  // Each subject's label is one cell merged down its rows (the template merges B:C row by row).
  for (const { group: g, rolls, row, rows } of form) {
    const last = row + rows - 1;
    for (const m of sheet.mergeList()) {
      const [a, b] = m.getAttribute("ref").split(":").map(parseRef);
      if (a.col === 2 && b.col === 3 && a.row >= row && b.row <= last) sheet.removeMerge(m);
    }
    sheet.addMerge(`B${row}:C${last}`);
    sheet.set(`B${row}`, [`${g.degree} SEM ${g.sem}`, `(${g.branch} ${g.scheme})`, g.paperCode, g.abbr, g.code].filter(Boolean).join("\n"), labelStyle);
    rolls.forEach((roll, k) => sheet.set(`D${row + k}`, roll));
  }
}

// ------------------------------------------------------------------ answer books

function fillAnswerBooks(sheet, ctx, room, form) {
  sheet.set("A2", `DATE:- ${dateDash(ctx.date)}`);
  sheet.set("D2", `ROOM NO:- ${room.name}`);
  sheet.set("H2", `SHIFT:- ${ctx.shift}`);

  const top = ANSWER_TOP;
  const bottom = ANSWER_TOP + ANSWER_ROWS - 1;
  const srStyle = sheet.style("A5");
  const groupB = sheet.style("B5");
  const single = sheet.style("C7"); // a stand-alone bordered cell
  const mergeTop = sheet.style("C5");
  const mergeBottom = sheet.style("C6");

  for (const m of sheet.mergeList()) {
    const [a, b] = m.getAttribute("ref").split(":").map(parseRef);
    if (a.col <= 3 && b.col === a.col && a.row >= top && a.row <= bottom) {
      if (a.col === 3) for (let r = a.row; r <= b.row; r++) sheet.cell(`C${r}`).setAttribute("s", single);
      sheet.removeMerge(m);
    }
  }
  for (let r = top; r <= bottom; r++) {
    for (const col of ["A", "B", "C"]) sheet.set(`${col}${r}`, null);
  }

  const groups = form.map((e) => e.group);
  const runs = (key) => {
    const out = [];
    for (let i = 0; i < groups.length;) {
      let j = i;
      while (j + 1 < groups.length && key(groups[j + 1]) === key(groups[i])) j++;
      out.push([i, j]);
      i = j + 1;
    }
    return out;
  };

  // One Sr No per exam, its cell and the exam's merged over the exam's subjects.
  runs(examText).forEach(([i, j], n) => {
    sheet.set(`A${top + i}`, n + 1, srStyle);
    sheet.set(`B${top + i}`, examText(groups[i]), groupB);
    if (j > i) {
      sheet.addMerge(`A${top + i}:A${top + j}`);
      sheet.addMerge(`B${top + i}:B${top + j}`);
    }
  });

  // Same subject on consecutive rows (another exam) -> one merged cell, like the sample.
  for (const [i, j] of runs(subjectText)) {
    const text = subjectText(groups[i]);
    if (j === i) {
      sheet.set(`C${top + i}`, text, single);
    } else {
      sheet.set(`C${top + i}`, text, mergeTop);
      for (let k = i + 1; k < j; k++) sheet.set(`C${top + k}`, null, single);
      sheet.set(`C${top + j}`, null, mergeBottom);
      sheet.addMerge(`C${top + i}:C${top + j}`);
    }
  }
}

// ------------------------------------------------------------------ workbook

export async function buildFormC(ctx) {
  const zip = await openTemplate("form_c.xlsx");
  await brandProperties(zip, ctx.brand);
  const workbook = await readXml(zip, "xl/workbook.xml");
  const wbRels = await readXml(zip, "xl/_rels/workbook.xml.rels");
  const types = await readXml(zip, "[Content_Types].xml");
  const app = await readXml(zip, "docProps/app.xml");
  const sstDoc = await readXml(zip, "xl/sharedStrings.xml");
  for (const t of elems(sstDoc, "t")) {
    const text = NAME_FIXES.reduce((s, [wrong, right]) => s.replaceAll(wrong, right), brandFormC(t.textContent, ctx.brand));
    if (text === t.textContent) continue;
    while (t.firstChild) t.removeChild(t.firstChild);
    t.appendChild(sstDoc.createTextNode(text));
  }
  const strings = new Strings(sstDoc);

  const sheetsEl = first(workbook, "sheets");
  const templateSheets = elems(sheetsEl, "sheet");
  const relOf = (sheet) => Array.from(wbRels.getElementsByTagNameNS(PKG, "Relationship"))
    .find((rel) => rel.getAttribute("Id") === sheet.getAttributeNS(R, "id"));
  const templates = [];
  for (const sheet of templateSheets) {
    const rel = relOf(sheet);
    const part = `xl/${rel.getAttribute("Target")}`;
    const relsPart = part.replace("worksheets/", "worksheets/_rels/") + ".rels";
    templates.push({
      xml: await zip.file(part).async("string"),
      rels: zip.file(relsPart) ? await zip.file(relsPart).async("string") : null,
      part, relsPart, rel,
    });
  }
  const printer = new Map();
  for (const t of templates) {
    for (const m of (t.rels || "").matchAll(/Target="\.\.\/printerSettings\/([^"]+)"/g)) {
      printer.set(m[1], await zip.file(`xl/printerSettings/${m[1]}`).async("nodebuffer"));
    }
  }

  // Remove the template sheets; the new ones are built from their XML.
  for (const t of templates) {
    zip.remove(t.part);
    if (t.rels) zip.remove(t.relsPart);
    t.rel.parentNode.removeChild(t.rel);
    const override = Array.from(types.getElementsByTagNameNS(CT, "Override"))
      .find((o) => o.getAttribute("PartName") === `/${t.part}`);
    if (override) override.parentNode.removeChild(override);
  }
  for (const s of templateSheets) sheetsEl.removeChild(s);
  for (const name of printer.keys()) zip.remove(`xl/printerSettings/${name}`);

  const titles = [];
  let n = 0;
  let sharedRefs = 0;
  // Sheets B6-1 and B6-2 for a room's first Form-C, then B6-1(2) and B6-2(2), and so on.
  const pages = ctx.rooms.flatMap((room) => formsOf(room).map((form, k) => ({ room, form, suffix: k ? `(${k + 1})` : "" })));
  for (const { room, form, suffix } of pages) {
    for (const [i, fill] of [[0, fillDiary], [1, fillAnswerBooks]]) {
      n += 1;
      const name = `${room.sheet}-${i + 1}${suffix}`;
      const sheet = new Sheet(templates[i].xml, strings);
      fill(sheet, ctx, room, form);
      for (const view of elems(sheet.doc, "sheetView")) {
        if (n === 1) view.setAttribute("tabSelected", "1");
        else view.removeAttribute("tabSelected");
      }
      sharedRefs += elems(sheet.doc, "c").filter((c) => c.getAttribute("t") === "s").length;
      zip.file(`xl/worksheets/sheet${n}.xml`, sheet.xml());

      if (templates[i].rels) {
        let rels = templates[i].rels;
        for (const [file, data] of printer) {
          const copy = `printerSettings${n}_${file.replace(/\D/g, "")}.bin`;
          if (rels.includes(file)) {
            zip.file(`xl/printerSettings/${copy}`, data);
            rels = rels.replace(`../printerSettings/${file}`, `../printerSettings/${copy}`);
          }
        }
        zip.file(`xl/worksheets/_rels/sheet${n}.xml.rels`, rels);
      }

      const rel = wbRels.createElementNS(PKG, "Relationship");
      rel.setAttribute("Id", `rIdSheet${n}`);
      rel.setAttribute("Type", WORKSHEET_TYPE);
      rel.setAttribute("Target", `worksheets/sheet${n}.xml`);
      wbRels.documentElement.appendChild(rel);

      const el = workbook.createElementNS(S, "sheet");
      el.setAttribute("name", name);
      el.setAttribute("sheetId", String(n));
      el.setAttributeNS(R, "r:id", `rIdSheet${n}`);
      sheetsEl.appendChild(el);

      const override = types.createElementNS(CT, "Override");
      override.setAttribute("PartName", `/xl/worksheets/sheet${n}.xml`);
      override.setAttribute("ContentType", WORKSHEET_CT);
      types.documentElement.appendChild(override);
      titles.push(name);
    }
  }

  const view = first(workbook, "workbookView");
  if (view) view.setAttribute("activeTab", "0");

  // docProps/app.xml lists the sheet names.
  const vectors = Array.from(app.getElementsByTagNameNS(VT, "vector"));
  const i4 = app.getElementsByTagNameNS(VT, "i4")[0];
  if (i4) i4.textContent = String(titles.length);
  const titleVec = vectors.find((v) => v.getAttribute("baseType") === "lpstr");
  if (titleVec) {
    while (titleVec.firstChild) titleVec.removeChild(titleVec.firstChild);
    for (const t of titles) {
      const el = app.createElementNS(VT, "vt:lpstr");
      el.appendChild(app.createTextNode(t));
      titleVec.appendChild(el);
    }
    titleVec.setAttribute("size", String(titles.length));
  }

  strings.finish(sharedRefs);
  writeXml(zip, "xl/workbook.xml", workbook);
  writeXml(zip, "xl/_rels/workbook.xml.rels", wbRels);
  writeXml(zip, "[Content_Types].xml", types);
  writeXml(zip, "docProps/app.xml", app);
  writeXml(zip, "xl/sharedStrings.xml", sstDoc);
  return toBuffer(zip);
}
