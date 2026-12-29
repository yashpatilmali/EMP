// The college's own details in the documents. The templates are the papers of the
// centre the portal was first made for, so its name, place and centre code are
// written in them; for every other college they are replaced by the details
// entered in the setup wizard. `ctx.brand` holds those details, and is missing
// for the first centre, whose papers stay exactly as the samples are.

import { fullName, headingLines } from "../../../shared/college.js";
import { all, paragraphText, readXml, replaceText, setParagraph, writeXml } from "./xml.js";

const FIELDS = ["college", "shortName", "place", "centre", "centreName", "headUniversity", "headCollege", "controlRoom"];

/** Settings -> the details the documents print, or null when the samples' own text is right. */
export function brandOf(settings) {
  if (settings.sampleHeadings) return null;
  return Object.fromEntries(FIELDS.map((key) => [key, String(settings[key] ?? "").trim()]));
}

/** An exam day's context with the college's details; the centre is the college's own unless the day names another. */
export function withBrand(ctx, settings) {
  const brand = brandOf(settings);
  if (!brand) return ctx;
  return { ...ctx, brand, centre: ctx.centre || brand.centre, centreName: ctx.centreName || brand.centreName };
}

/** Author and company in the file's properties (File → Info in Word), where the samples name the first centre's staff. */
export async function brandProperties(zip, brand) {
  if (!brand) return;
  for (const [part, values] of [
    ["docProps/core.xml", { "dc:creator": brand.shortName, "cp:lastModifiedBy": brand.shortName }],
    ["docProps/app.xml", { Company: fullName(brand) }],
  ]) {
    const doc = await readXml(zip, part);
    for (const [tag, value] of Object.entries(values)) {
      for (const el of Array.from(doc.getElementsByTagName(tag))) el.textContent = value;
    }
    writeXml(zip, part, doc);
  }
}

const UNIVERSITY_LINE = /AMRAVATI UNIVERSITY/;
const COLLEGE_LINE = /^.*\S\s+CENT(?:ER|RE)\s*\(\d+\)/; // "SSGM COLLEGE OF ENGINEERING, SHEGAON CENTRE (0312)"

/**
 * The two heading lines (university, college with its centre code) of a table's first rows.
 * Done after the session and year are filled in: they replace any "20xx", and a centre code may look like a year.
 */
export function brandHeading(trs, brand) {
  if (!brand) return;
  const [university, college] = headingLines(brand);
  for (const p of trs.flatMap((tr) => all(tr, "p"))) {
    const text = paragraphText(p);
    if (UNIVERSITY_LINE.test(text)) replaceText(p, /.+/, university);
    else if (COLLEGE_LINE.test(text)) replaceText(p, COLLEGE_LINE, college);
  }
}

/** The lines under the Officer In Charge's name, and the exam control room, on the invigilators' letters and sign sheet. */
export function brandLetter(paragraphs, brand) {
  if (!brand) return;
  for (const p of paragraphs) {
    const text = paragraphText(p).trim();
    if (text === "SSGM College of Engineering,") setParagraph(p, `${brand.college},`);
    else if (text === "SSGMCE, Shegaon") setParagraph(p, [brand.shortName, brand.place].filter(Boolean).join(", "));
    else if (/^Exam Centre \d+, /.test(text)) setParagraph(p, `Exam Centre ${brand.centre}, ${brand.place}.`);
    else replaceText(p, /: EXAM CONTROL ROOM D 114/, brand.controlRoom ? `: EXAM CONTROL ROOM ${brand.controlRoom}` : "");
  }
}

/** "परीक्षा केंद्राचे नांव : S. S. G. M. College of Engineering, Shegaon" of the Form-C -> this college. */
export function brandFormC(text, brand) {
  return brand ? text.replace(/(परीक्षा केंद्राचे नांव\s*:\s*).+/, (_, label) => `${label}${fullName(brand)}`) : text;
}

/**
 * A dispatch detail that was left out prints as a line to fill in by hand, `length` characters long.
 * For the first centre it stays empty here, and the paper keeps what the sample has.
 */
export const orLine = (value, brand, length = 12) => value || (brand ? "_".repeat(length) : "");
