// Answer-book dispatch papers sent with the sealed bundles to the central
// assessment collection centre, filled into copies of the sample files:
//
//   answerbook_details.docx – गठ्ठ्यांचे विवरणपत्रक, the bundle statement: one
//       row per subject of the shift, with the bundle and answer-book counts.
//   abstract_slip.docx – संक्षेपसूची, the abstract slip: one page per subject,
//       pasted on its bundle, with the absent students' examination numbers.
//
// Both samples are typed in the legacy Kiran (ASCII-mapped) Marathi font for
// part of their text and in Unicode Devanagari for the rest; only the fields
// are replaced, so every font, box and border of the sample is kept.
//
// What the portal does not hold is left exactly as it is in the sample (an
// empty line to fill in by hand). The letter number, its date and the collection
// centre are written in the samples: when one is left out it becomes such a line,
// except for the first centre, which keeps the sample's (see brand.js).

import { examLabel, slipBranch } from "../../../shared/planner.js";
import { brandProperties, orLine } from "./brand.js";
import {
  W, all, breakPageBefore, cells, kid, kids, openTemplate, paragraphText, readXml, replaceRows, replaceText,
  rows, setCell, setParagraph, toBuffer, two, writeXml,
} from "./xml.js";

const DOC = "word/document.xml";

/** "2026-05-26" -> "26.05.26", the date format of both samples. */
export function dateDot(iso) {
  const [y, m, d] = String(iso || "").split("-");
  return y ? `${d}.${m}.${y.slice(2)}` : "";
}

/** Number of bundles written out in the statement's total row: "Six  Bundle". */
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"];
export const bundleWords = (n) => `${WORDS[n] ?? String(n)}  ${n === 1 ? "Bundle" : "Bundles"}`;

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

async function finish({ zip, doc }) {
  writeXml(zip, DOC, doc);
  return toBuffer(zip);
}

/** The letter the bundles are sent under and where they go, as both papers print them. */
const dispatch = (ctx) => ({
  letter: orLine(ctx.letter, ctx.brand),
  letterDate: orLine(dateDot(ctx.letterDate), ctx.brand),
  collectionCentre: orLine(ctx.collectionCentre, ctx.brand, 30),
});

/**
 * Every paragraph of the node, in document order: the node itself when it is a
 * paragraph, and every paragraph nested in it – the slips are drawn with text
 * boxes anchored in a paragraph, so the fields are in paragraphs inside it.
 */
function allParagraphs(node) {
  const nested = all(node, "p");
  // A paragraph that anchors text boxes is skipped: its own runs are the boxes
  // themselves, so reading it would join the text of every box on the slip into
  // one string and a replacement there would run over the neighbouring boxes.
  if (node.localName !== "p" || nested.length) return nested;
  return [node];
}

/**
 * Replace `pattern` in every paragraph that matches it, keeping the text that
 * $1, $2… stand for (`replaceText` itself puts the replacement in as it is).
 * A floating text box is stored twice in these samples – once for Word 2010+
 * (mc:Choice) and once as VML (mc:Fallback) – and both copies must be changed
 * to stay in step, so the replacement is not stopped at the first hit.
 */
function replaceEverywhere(node, pattern, repl) {
  let hits = 0;
  for (const p of allParagraphs(node)) {
    // A fresh regex each time: `exec` on a /g pattern would carry its lastIndex over.
    const re = new RegExp(pattern.source, pattern.flags.replace(/g/g, ""));
    const m = re.exec(all(p, "t").map((t) => t.textContent).join(""));
    if (!m) continue;
    const text = String(repl).replace(/\$(\d)/g, (_, d) => m[Number(d)] ?? "");
    if (replaceText(p, re, text)) hits++;
  }
  return hits;
}

function replaceFirst(node, pattern, repl) {
  for (const p of allParagraphs(node)) {
    const re = new RegExp(pattern.source, pattern.flags.replace(/g/g, ""));
    const m = re.exec(all(p, "t").map((t) => t.textContent).join(""));
    if (!m) continue;
    const text = String(repl).replace(/\$(\d)/g, (_, d) => m[Number(d)] ?? "");
    return replaceText(p, re, text);
  }
  return false;
}

/**
 * Write a value on one of the slip's ruled lines: "विषय :  ______" becomes
 * "विषय :  KOM ___", the underscores shortened by what the value takes, so the
 * line keeps its width and the fields of the box stay where they are. An empty
 * value leaves the line as the sample has it, to be filled in by hand.
 * `pattern` must capture the label as $1 and the underscores as $2.
 */
function onLine(node, pattern, value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  let hits = 0;
  for (const p of allParagraphs(node)) {
    const re = new RegExp(pattern.source, pattern.flags.replace(/g/g, ""));
    const m = re.exec(all(p, "t").map((t) => t.textContent).join(""));
    if (!m) continue;
    const rule = m[2].length > text.length + 2 ? "_".repeat(m[2].length - text.length - 2) : "";
    if (replaceText(p, re, `${m[1]}${text} ${rule}`)) hits++;
  }
  return hits;
}

/**
 * The other branches writing a paper, as the sample's narrow "प्रश्न पत्रिका"
 * cell prints them: "ELPO+EXTC" on one line, a longer list broken after a "+"
 * ("MECH+ELPO+" / "CSE+IT"). Breaking it here keeps the column's width.
 */
const BRANCHES_PER_LINE = 10; // characters that fit on one line of the cell

export function wrapBranches(text) {
  const parts = String(text).split("+").filter(Boolean);
  const lines = [];
  let line = "";
  parts.forEach((part, i) => {
    const piece = i < parts.length - 1 ? `${part}+` : part;
    if (line && line.length + piece.length > BRANCHES_PER_LINE) {
      lines.push(line);
      line = piece;
    } else {
      line += piece;
    }
  });
  if (line) lines.push(line);
  return lines;
}

// ------------------------------------------------------------------ bundle statement

const LETTER_RE = /(तक्ता\s*क्रमांक\s*:\s*).*/;
const LETTER_DATE_RE = /(दिनांक\s*:\s*)\d{2}\.\d{2}\.\d{2}/;
const COLLECTION_RE = /(संकलन केंद्र\s*\(नाव\)\s*:\s*).*/;
const CENTRE_NO_RE = /(परीक्षा केंद्र\s*क्रमांक\s*)\d+/;
const CENTRE_NAME_RE = /(परीक्षा केंद्र\s*\(नाव\)\s*:\s*).*/;
const HEADING_SESSION_RE = /(?:हिवाळी|उन्हाळी)(\s*परीक्षा\s*)\d{4}/;

/**
 * गठ्ठ्यांचे विवरणपत्रक: the sample's table has a heading row, one row per
 * subject and a total row. Row 1 carries the shift label ("Shift-II") above
 * its serial number, so the first row is cloned from it and the rest from the
 * plain rows below.
 *
 * ctx = buildContext(...) – uses date, shift, session, year, groups
 *       (abbr, paperCode, bundles, answerbooks, remark) and the dispatch
 *       fields (letter, letterDate, collectionCentre, centre, centreName).
 */
export async function buildAnswerbookDetails(ctx) {
  const t = await load("answerbook_details.docx", ctx.brand);

  // Letter number and its date, above the address. The "idnaaMk--------/------/2026"
  // line at the foot is left to be signed by hand: only a real date is replaced.
  const { letter, letterDate, collectionCentre } = dispatch(ctx);
  if (letter) replaceEverywhere(t.body, LETTER_RE, `$1${letter}`);
  if (letterDate) replaceEverywhere(t.body, LETTER_DATE_RE, `$1${letterDate}`);

  const tbl = kids(t.body, "tbl")[0];
  const rs = rows(tbl);
  const [head, firstProto, nextProto] = [rs[0], rs[1], rs[2]];
  const totalRow = rs[rs.length - 1];

  const bundleRows = ctx.groups.map((g, i) => {
    const tr = (i === 0 ? firstProto : nextProto).cloneNode(true);
    const tcs = cells(tr);
    // The first row's serial cell also holds the shift label on the line above it.
    if (i === 0) setCell(tcs[0], [`Shift-${ctx.shift}`, two(i + 1)]);
    else setCell(tcs[0], two(i + 1));
    setCell(tcs[1], dateDot(ctx.date));
    // A copy-case bundle is listed under the exam it belongs to, as in the sample.
    setCell(tcs[2], g.copyCase ? [examLabel(g), "COPY CASE"] : examLabel(g));
    setCell(tcs[3], g.abbr);
    // The paper code, and under it the other branches writing the same paper.
    setCell(tcs[4], g.withBranches ? [g.paperCode, ...wrapBranches(g.withBranches)] : g.paperCode);
    setCell(tcs[5], two(g.bundles));
    setCell(tcs[6], g.answerbooks === 0 ? "निरंक" : two(g.answerbooks));
    setCell(tcs[7], g.remark);
    return tr;
  });
  replaceRows(tbl, rs.slice(1, rs.length - 1), bundleRows);

  // Total row: the number of bundles, in figures and in words.
  const totals = cells(totalRow);
  if (totals[1]) setCell(totals[1], `(${two(ctx.bundleTotal)})`);
  if (totals[2]) setCell(totals[2], bundleWords(ctx.bundleTotal));

  // Session and year of the heading, and the dispatch and examination centre.
  if (ctx.year) {
    const sessionLabel = String(ctx.session).toUpperCase() === "WINTER" ? "हिवाळी" : "उन्हाळी";
    replaceEverywhere(t.body, HEADING_SESSION_RE, `${sessionLabel}$1${ctx.year}`);
  }
  if (collectionCentre) {
    replaceFirst(t.body, COLLECTION_RE, `$1${collectionCentre}`);
  }
  if (ctx.centre) replaceEverywhere(t.body, CENTRE_NO_RE, `$1${ctx.centre}`);
  if (ctx.centreName) replaceEverywhere(t.body, CENTRE_NAME_RE, `$1${ctx.centreName}`);

  return finish(t);
}

// ------------------------------------------------------------------ abstract slip

const SESSION_RE = /(SUMMER|WINTER)\s*\d{4}/i;
// "शाखा : BE I SEM  MECH ( CBCS) BACKLOG" runs straight into "विषय :" in the same line.
const BRANCH_RE = /(शाखा\s*:\s*).*?(?=विषय\s*:)/;
// "पत्र क्रमांक:  L-01दिनांक : 20.04.2026" – one line; "परीक्षेचा दिनांक" is a different field.
const SLIP_LETTER_RE = /(पत्र क्रमांक:\s*)[^\s]*?(?=दिनांक|$)/;
const SLIP_DATE_RE = /(?<!परीक्षेचा )(दिनांक\s*:\s*)[\d.]+/;

/**
 * संक्षेपसूची, one page per bundle. The whole slip is drawn with floating text
 * boxes anchored in the sample's paragraphs, so a page is copied by copying
 * every block of the body and starting the first one on a new page.
 */
export async function buildAbstractSlips(ctx) {
  const t = await load("abstract_slip.docx", ctx.brand);
  const proto = t.blocks;
  for (const n of proto) t.body.removeChild(n);

  ctx.groups.forEach((g, i) => {
    const nodes = proto.map((n) => n.cloneNode(true));
    // Each slip is filled on its own copy of the blocks.
    for (const node of nodes) fillSlip(node, ctx, g);
    // Word refuses a document whose drawings share an id, so every copy's
    // shapes are renumbered before it is added.
    if (i) for (const node of nodes) renumberShapes(node, i);
    for (const n of nodes) t.body.insertBefore(n, t.sectPr);
    // Every slip is a section of its own, so it starts on a fresh page and its
    // boxes are placed from that page exactly as the sample places them. The
    // blocks themselves are left as the sample has them, untouched.
    if (i < ctx.groups.length - 1) endSection(t, nodes);
  });

  return finish(t);
}

/**
 * Close a slip with a section of its own, so the next one starts on a new page
 * and lays its boxes out from that page just as the sample does. The section
 * copies the document's own settings (Legal paper, the sample's margins) and
 * only its break type says "next page"; the slip's blocks are not touched.
 */
function endSection(t, nodes) {
  // The sample is three sections, and its second block ends one that breaks the
  // page. Repeated once per slip that break is what starts each slip on a page
  // of its own, so nothing has to be added: the slip's own section closes the
  // body instead, and the blocks stay exactly as the sample has them.
  const last = [...nodes].reverse().find((n) => n.localName === "p");
  if (!last) return;
  let pPr = kid(last, "pPr");
  if (!pPr) {
    pPr = t.doc.createElementNS(W, "w:pPr");
    last.insertBefore(pPr, last.firstChild);
  }
  if (kids(pPr, "sectPr").length) return; // already ends a section
  const sect = t.sectPr.cloneNode(true); // the body's own settings, continuous
  pPr.appendChild(sect); // sectPr follows the paragraph-mark formatting
}

/**
 * Give one copy of the slip its own drawing identifiers. The sample's text
 * boxes are stored as both DrawingML (wp:docPr) and VML (v:shape), and Word
 * treats a document whose drawings repeat an id or a shape name as damaged, so
 * each copy after the first is renumbered by its slip number.
 */
function renumberShapes(node, slip) {
  for (const el of allElements(node)) {
    const name = el.localName;
    if (name === "docPr" || name === "cNvPr") {
      // Numeric ids must stay unique and within Word's 32-bit range.
      const id = Number(el.getAttribute("id"));
      if (Number.isFinite(id)) el.setAttribute("id", String((id + slip * 1000) % 2147483647));
      const label = el.getAttribute("name");
      if (label) el.setAttribute("name", `${label} ${slip + 1}`);
    } else if (name === "shape" || name === "rect" || name === "group" || name === "oval" || name === "line") {
      const id = el.getAttribute("id");
      // The shared "_x0000_t202" shape *type* is referenced by o:spt and is left alone.
      if (id && id !== "_x0000_t202") el.setAttribute("id", `${id}_s${slip + 1}`);
    }
  }
}

/** Every element of the node, the node itself included. */
function allElements(node) {
  const out = [];
  const walk = (el) => {
    out.push(el);
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) walk(c);
  };
  walk(node);
  return out;
}

/** One slip's fields, in whichever block of the page they appear. */
function fillSlip(node, ctx, g) {
  // Letter number and date.
  const { letter, letterDate, collectionCentre } = dispatch(ctx);
  if (letter) replaceEverywhere(node, SLIP_LETTER_RE, `$1${letter}`);
  if (letterDate) replaceEverywhere(node, SLIP_DATE_RE, `$1${letterDate}`);

  // Collection centre (संकलन केन्द्र), typed in the sample in the Kiran font.
  if (collectionCentre) replaceEverywhere(node, /(संकलन केन्द्र\s*:\s*).*/, `$1${collectionCentre}`);

  // Examination, paper code, branch, subject and the exam date. The ruled lines
  // are kept around the value, so an empty field still prints its line.
  replaceEverywhere(node, SESSION_RE, `${ctx.session.toUpperCase()} ${ctx.year}`);
  onLine(node, /(प्रश्नपत्रिका\s*:\s*)(_+)/, g.paperCode);
  // "शाखा" names the exam as the control sheet does, e.g. "BE I SEM  MECH ( CBCS) BACKLOG".
  replaceEverywhere(node, BRANCH_RE, `$1${slipBranch(g)}`);
  // The subject as the control sheet names it, the short name when there is no name.
  onLine(node, /(विषय\s*:\s*)(_+)/, g.name || g.abbr);
  onLine(node, /(परीक्षेचा दिनांक\s*:\s*)(_+)/, dateDot(ctx.date));

  // The counts in the boxed table: centre number and the answer books in the bundle.
  for (const tbl of all(node, "tbl")) fillSlipTable(tbl, ctx, g);

  // Absent students' examination numbers and how many there are.
  fillAbsent(node, g.absent.map((a) => a.roll));

  // "एकूण . . . उत्तरपत्रिकांचा/चे मोहोरबंद गठ्ठा" – the bundles sent, on its dotted line.
  for (const p of allParagraphs(node)) {
    const re = /(निर्देशित परीक्षेच्या एकूण\s)([.\s]{8,})/;
    const m = re.exec(all(p, "t").map((t) => t.textContent).join(""));
    if (!m) continue;
    const label = ` ${two(g.bundles)} `;
    const dots = m[2].length > label.length ? m[2].slice(label.length) : "";
    replaceText(p, re, `${m[1]}${label}${dots}`);
  }
}

/**
 * The slip's boxed table: "परीक्षा केन्द्र क्रमांक" (centre number), the answer
 * books in the bundle, and the malpractice rows, which stay empty when there
 * are none.
 */
function fillSlipTable(tbl, ctx, g) {
  const rs = rows(tbl);
  for (const tr of rs) {
    const tcs = cells(tr);
    if (tcs.length < 2) continue;
    const label = paragraphText(kids(tcs[0], "p")[0] || tcs[0]).trim();
    if (label.startsWith("परीक्षा केन्द्र क्रमांक") && ctx.centre) setCell(tcs[1], ctx.centre);
    else if (label.startsWith("गठ्‌ठ्यातील एकूण") || label.startsWith("गठ्ठ्यातील एकूण")) {
      setCell(tcs[1], String(g.answerbooks));
    } else if (label.startsWith("विद्यापीठाकडे गैरप्रकार")) {
      setCell(tcs[1], g.malpractice.length ? g.malpractice : [""]);
    } else if (label.startsWith("गैरप्रकारातील उत्तरपत्रिकांची")) {
      setCell(tcs[1], g.malpractice.length ? two(g.malpractice.length) : "");
    }
  }
}

/**
 * The absent examination numbers go on the ruled lines of the slip's box, and
 * their number after "एकूण संख्या:". The sample's lines are a row of
 * underscores: the roll numbers are written in front of them, so the box keeps
 * its look when there are none.
 */
function fillAbsent(node, rolls) {
  if (!rolls.length) return; // all present: the box keeps its empty line
  const list = rolls.join(",  ");
  // The box is a heading ("गैरहजर असणाऱ्या … परीक्षा क्रमांक") and, below it, one
  // long rule to write the numbers on; the numbers go in front of the rule, which
  // is shortened by as much, so the box keeps its height.
  // The box is stored twice (mc:Choice and mc:Fallback), so every copy of the
  // rule that follows a heading is filled, not just the first.
  const paras = allParagraphs(node);
  let afterHeading = false;
  for (const p of paras) {
    if (paragraphText(p).trim().startsWith("गैरहजर असणाऱ्या")) {
      afterHeading = true;
      continue;
    }
    if (!afterHeading) continue;
    const re = /^(_{20,})/;
    const m = re.exec(all(p, "t").map((t) => t.textContent).join(""));
    if (!m) continue;
    const rule = m[1].length > list.length + 2 ? "_".repeat(m[1].length - list.length - 2) : "";
    replaceText(p, re, `${list}  ${rule}`);
    afterHeading = false; // this copy is done; wait for the next heading
  }
}
