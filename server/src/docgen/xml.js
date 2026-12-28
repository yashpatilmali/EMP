// Shared helpers: date/time formats used by the documents and Office XML editing.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";

export const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "templates");
export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

// ------------------------------------------------------------------ formats

const ymd = (iso) => iso.split("-"); // "2026-05-02" -> ["2026", "05", "02"]

export function dateDash(iso) { // 02-05-2026
  const [y, m, d] = ymd(iso);
  return `${d}-${m}-${y}`;
}

export function dateSlash(iso) { // 02/05/2026
  const [y, m, d] = ymd(iso);
  return `${d}/${m}/${y}`;
}

/** "09:00" -> "9:00 AM" ({pad: true} -> "09:00 AM", {ampm: false} -> "9:00"). */
export function clock(hhmm, { pad = false, ampm = true } = {}) {
  const [h, m] = hhmm.split(":").map(Number);
  const h12 = h % 12 || 12;
  const text = `${pad ? String(h12).padStart(2, "0") : h12}:${String(m).padStart(2, "0")}`;
  return ampm ? `${text} ${h < 12 ? "AM" : "PM"}` : text;
}

export const two = (n) => String(n).padStart(2, "0"); // 4 -> "04"

// ------------------------------------------------------------------ packages

export async function openTemplate(name) {
  return JSZip.loadAsync(await fs.readFile(path.join(TEMPLATES, name)));
}

export async function readXml(zip, part) {
  return new DOMParser().parseFromString(await zip.file(part).async("string"), "text/xml");
}

export function writeXml(zip, part, doc) {
  zip.file(part, new XMLSerializer().serializeToString(doc));
}

export function toBuffer(zip) {
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ------------------------------------------------------------------ docx XML

/** Direct children of `el` in the w: namespace with the given local name. */
export function kids(el, local) {
  const out = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && n.namespaceURI === W && n.localName === local) out.push(n);
  }
  return out;
}

const kid = (el, local) => kids(el, local)[0] || null;
const all = (el, local) => Array.from(el.getElementsByTagNameNS(W, local));

export const rows = (tbl) => kids(tbl, "tr");
export const cells = (tr) => kids(tr, "tc");

export function paragraphText(p) {
  return all(p, "t").map((t) => t.textContent).join("");
}

/** Run formatting to reuse: the first text run's, else the paragraph mark's. */
function textRpr(el) {
  for (const r of all(el, "r")) {
    if (kid(r, "t")) return kid(r, "rPr");
  }
  for (const ppr of all(el, "pPr")) {
    const rpr = kid(ppr, "rPr");
    if (rpr) return rpr;
  }
  return null;
}

function newRun(doc, rpr, text) {
  const r = doc.createElementNS(W, "w:r");
  if (rpr) r.appendChild(rpr.cloneNode(true));
  const t = doc.createElementNS(W, "w:t");
  t.setAttributeNS(XML_NS, "xml:space", "preserve");
  t.appendChild(doc.createTextNode(text));
  r.appendChild(t);
  return r;
}

/** Replace a paragraph's text, keeping its paragraph and run formatting. */
export function setParagraph(p, text, rpr = textRpr(p)) {
  const keep = rpr ? rpr.cloneNode(true) : null;
  for (const child of Array.from(p.childNodes)) {
    if (!(child.nodeType === 1 && child.localName === "pPr")) p.removeChild(child);
  }
  if (text) p.appendChild(newRun(p.ownerDocument, keep, text));
}

/** Replace a table cell's text (one paragraph per line), keeping formatting. */
export function setCell(tc, lines) {
  const list = Array.isArray(lines) ? (lines.length ? lines : [""]) : [lines];
  const paras = kids(tc, "p");
  const proto = paras[0];
  const rpr = textRpr(tc);
  const keep = rpr ? rpr.cloneNode(true) : null;
  for (const line of list) {
    const p = proto.cloneNode(true);
    setParagraph(p, String(line), keep);
    tc.appendChild(p);
  }
  for (const p of paras) tc.removeChild(p);
}

/**
 * Replace the first match of `pattern` in a paragraph, also when the text is
 * split over several runs; the run where the match starts gets the new text,
 * so each run keeps its own formatting. Returns whether it matched.
 */
export function replaceText(p, pattern, repl) {
  const ts = all(p, "t");
  const m = pattern.exec(ts.map((t) => t.textContent).join(""));
  if (!m) return false;
  const start = m.index;
  const end = start + m[0].length;
  let pos = 0;
  let placed = false;
  for (const t of ts) {
    const text = t.textContent;
    const from = pos;
    pos += text.length;
    if (pos <= start || from >= end) continue;
    const next = text.slice(0, Math.max(0, start - from)) + (placed ? "" : repl) + text.slice(Math.min(text.length, end - from));
    placed = true;
    while (t.firstChild) t.removeChild(t.firstChild);
    t.appendChild(t.ownerDocument.createTextNode(next));
    t.setAttributeNS(XML_NS, "xml:space", "preserve");
  }
  return true;
}

/** Start the paragraph on a new page. */
export function breakPageBefore(p) {
  let pPr = kid(p, "pPr");
  if (!pPr) {
    pPr = p.ownerDocument.createElementNS(W, "w:pPr");
    p.insertBefore(pPr, p.firstChild);
  }
  pPr.insertBefore(p.ownerDocument.createElementNS(W, "w:pageBreakBefore"), pPr.firstChild);
}

/** Regex-replace inside each paragraph of a cell (keeps formatting). */
export function replaceInCell(tc, pattern, repl) {
  for (const p of kids(tc, "p")) {
    const old = paragraphText(p);
    const next = old.replace(pattern, repl);
    if (next !== old) setParagraph(p, next);
  }
}

/** state: "restart", "continue" or null (no vertical merge). */
export function setVmerge(tc, state) {
  const tcPr = kid(tc, "tcPr");
  let vm = kid(tcPr, "vMerge");
  if (state === null) {
    if (vm) tcPr.removeChild(vm);
    return;
  }
  if (!vm) {
    vm = tc.ownerDocument.createElementNS(W, "w:vMerge");
    // vMerge must follow tcW / gridSpan / hMerge in the schema.
    const anchor = ["tcW", "gridSpan", "hMerge"].map((n) => kid(tcPr, n)).filter(Boolean).pop();
    tcPr.insertBefore(vm, anchor ? anchor.nextSibling : tcPr.firstChild);
  }
  if (state === "restart") vm.setAttributeNS(W, "w:val", "restart");
  else vm.removeAttribute("w:val");
}

export const cellWidth = (tc) => Number(kid(kid(tc, "tcPr"), "tcW").getAttribute("w:w"));

export function setCellWidth(tc, width) {
  kid(kid(tc, "tcPr"), "tcW").setAttributeNS(W, "w:w", String(width));
}

function setGridSpan(tc, span) {
  const tcPr = kid(tc, "tcPr");
  let gs = kid(tcPr, "gridSpan");
  if (span <= 1) {
    if (gs) tcPr.removeChild(gs);
    return;
  }
  if (!gs) {
    gs = tc.ownerDocument.createElementNS(W, "w:gridSpan");
    tcPr.insertBefore(gs, kid(tcPr, "tcW").nextSibling); // gridSpan follows tcW in the schema
  }
  gs.setAttributeNS(W, "w:val", String(span));
}

/**
 * Rebuild the table grid from the cell widths of every row and set each
 * cell's gridSpan to match (after cells of a row were re-cut).
 */
export function regrid(tbl) {
  const edges = new Set([0]);
  for (const tr of rows(tbl)) {
    let x = 0;
    for (const tc of cells(tr)) edges.add((x += cellWidth(tc)));
  }
  const xs = [...edges].sort((a, b) => a - b);
  const grid = kid(tbl, "tblGrid");
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  for (let i = 1; i < xs.length; i++) {
    const col = tbl.ownerDocument.createElementNS(W, "w:gridCol");
    col.setAttributeNS(W, "w:w", String(xs[i] - xs[i - 1]));
    grid.appendChild(col);
  }
  for (const tr of rows(tbl)) {
    let x = 0;
    for (const tc of cells(tr)) {
      const start = x;
      x += cellWidth(tc);
      setGridSpan(tc, xs.filter((e) => e > start && e <= x).length);
    }
  }
}

export const GREY_SHADING = { val: "clear", color: "auto", fill: "A6A6A6", themeFill: "background1", themeFillShade: "A6" };
export const NO_SHADING = { val: "clear", color: "auto", fill: "auto" };

export function setShading(tc, attrs) {
  const shd = kid(kid(tc, "tcPr"), "shd");
  for (const a of Array.from(shd.attributes)) shd.removeAttribute(a.name);
  for (const [k, v] of Object.entries(attrs)) shd.setAttributeNS(W, `w:${k}`, v);
}

/** For consecutive equal keys return "restart"/"continue"; single rows -> null. */
export function mergeStates(keys) {
  return keys.map((key, i) => {
    if (i > 0 && keys[i - 1] === key) return "continue";
    if (i + 1 < keys.length && keys[i + 1] === key) return "restart";
    return null;
  });
}

/** Put newRows where oldRows were (oldRows must be consecutive). */
export function replaceRows(tbl, oldRows, newRows) {
  for (const tr of newRows) tbl.insertBefore(tr, oldRows[0]);
  for (const tr of oldRows) tbl.removeChild(tr);
}

export { kid, all };
