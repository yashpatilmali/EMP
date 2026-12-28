import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import JSZip from "jszip";

import { ControlSheetError, ROLL_RE, SUBJECT_CODE_RE, parseAttendanceSheet, parseControlSheet } from "./extractor.js";
import { AttendanceSheet, ControlSheet, Duty, ExamDay, Faculty, Room, Setting, Shift, Student, Subject, facultyKey, seed } from "./models.js";
import { PlanError, buildContext } from "../../shared/planner.js";
import { buildFormC } from "./docgen/formc.js";
import { buildCp, buildDailyReport, buildDutyDetails, buildSp } from "./docgen/word.js";
import { buildDutyLetters, buildDutySignSheets } from "./docgen/duty.js";
import { buildAbstractSlips, buildAnswerbookDetails } from "./docgen/answerbook.js";
import { dateDash } from "./docgen/xml.js";

const PORT = Number(process.env.PORT || 4000);
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/exam_portal";
const CLIENT_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "client", "dist");

const app = express();
app.use(express.json({ limit: "5mb" }));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 20 },
});

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ------------------------------------------------------------------ documents

const DOCUMENTS = {
  formc: { title: "Form-C", ext: "xlsx", build: buildFormC },
  sp: { title: "SP", ext: "docx", build: buildSp },
  cp: { title: "CP", ext: "docx", build: buildCp },
  daily: { title: "Daily Student Attendance Report", ext: "docx", build: buildDailyReport },
  duty: { title: "Duty Details", ext: "docx", build: buildDutyDetails },
  answerbook: { title: "Answerbook Details", ext: "docx", build: buildAnswerbookDetails },
  abstract: { title: "Abstract Slip", ext: "docx", build: buildAbstractSlips },
};
const MIME = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Saved exam day -> planner input. */
function plannerInput(day) {
  const absentees = {};
  for (const a of day.absentees || []) {
    absentees[a.group] = absentees[a.group] || {};
    absentees[a.group][a.roll] = a.name;
  }
  const bundles = {};
  for (const b of day.bundles || []) {
    bundles[b.group] = { count: b.count, answerbooks: b.answerbooks, remark: b.remark, malpractice: b.malpractice,
      withBranches: b.withBranches, copyCase: b.copyCase };
  }
  return { ...day, absentees, bundles };
}

/** Request body -> fields stored on the ExamDay document. */
function examDayFields(body) {
  const absentees = [];
  for (const [group, map] of Object.entries(body.absentees || {})) {
    for (const [roll, name] of Object.entries(map || {})) absentees.push({ group: Number(group), roll, name });
  }
  const bundles = [];
  for (const [group, b] of Object.entries(body.bundles || {})) {
    bundles.push({
      group: Number(group), count: b?.count, answerbooks: b?.answerbooks,
      remark: b?.remark, malpractice: b?.malpractice,
      withBranches: b?.withBranches, copyCase: b?.copyCase,
    });
  }
  const pick = ({ date, shift, start, end, session, year, chief, officer, groups, rooms, relievers,
    letter, letterDate, collectionCentre, centre, centreName }) =>
    ({ date, shift, start, end, session, year, chief, officer, groups, rooms, relievers,
      letter, letterDate, collectionCentre, centre, centreName });
  return { ...pick(body), absentees, bundles };
}

const disposition = (name) => `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`;
const fileName = (ctx, kind) => `${DOCUMENTS[kind].title} ${dateDash(ctx.date)}.${DOCUMENTS[kind].ext}`;

// ------------------------------------------------------------------ settings & masters

app.get("/api/settings", asyncRoute(async (req, res) => {
  // Recreated with defaults if it was ever deleted.
  res.json(await Setting.findOneAndUpdate(
    { key: "main" }, { $setOnInsert: { key: "main" } }, { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean());
}));

app.put("/api/settings", asyncRoute(async (req, res) => {
  const { chief, officer, collectionCentre, centre, centreName, letter } = req.body;
  res.json(await Setting.findOneAndUpdate(
    { key: "main" }, { chief, officer, collectionCentre, centre, centreName, letter }, { new: true, runValidators: true },
  ).lean());
}));

app.get("/api/subjects", asyncRoute(async (req, res) => {
  res.json(await Subject.find().sort({ code: 1 }).lean());
}));

app.put("/api/subjects/:code", asyncRoute(async (req, res) => {
  const { name, abbr, paperCode , branch } = req.body;
  res.json(await Subject.findOneAndUpdate(
    { code: req.params.code }, { name, abbr, paperCode, branch }, { new: true, upsert: true },
  ).lean());
}));

function crud(route, Model, fields, sort) {
  const pick = (body) => Object.fromEntries(fields.filter((f) => f in body).map((f) => [f, body[f]]));
  app.get(route, asyncRoute(async (req, res) => res.json(await Model.find().sort(sort).lean())));
  app.post(route, asyncRoute(async (req, res) => res.status(201).json(await Model.create(pick(req.body)))));
  app.put(`${route}/:id`, asyncRoute(async (req, res) => {
    res.json(await Model.findByIdAndUpdate(req.params.id, pick(req.body), { new: true, runValidators: true }).lean());
  }));
  app.delete(`${route}/:id`, asyncRoute(async (req, res) => {
    await Model.findByIdAndDelete(req.params.id);
    res.status(204).end();
  }));
}
crud("/api/rooms", Room, ["name", "sheet", "benches"], { name: 1 });
/** The invigilator already listed under this name (title dot, spacing and case aside), other than `id`. */
async function sameFaculty(name, id) {
  const key = facultyKey(name);
  return (await Faculty.find({}, { name: 1, department: 1 }).lean())
    .find((f) => facultyKey(f.name) === key && String(f._id) !== String(id ?? ""));
}
// Adding or renaming an invigilator must not make a second entry for the same person.
for (const [method, route] of [["post", "/api/faculty"], ["put", "/api/faculty/:id"]]) {
  app[method](route, asyncRoute(async (req, res, next) => {
    const twin = await sameFaculty(req.body.name, req.params.id);
    if (twin) return res.status(409).json({ errors: [`${twin.name} is already in the invigilator list`] });
    next();
  }));
}
crud("/api/faculty", Faculty, ["name", "department"], { name: 1 });
crud("/api/shifts", Shift, ["name", "start", "end"], { start: 1 });

app.post("/api/students/lookup", asyncRoute(async (req, res) => {
  const students = await Student.find({ roll: { $in: req.body.rolls || [] } }).lean();
  res.json(Object.fromEntries(students.map((s) => [s.roll, s.name])));
}));

app.get("/api/attendance-sheets", asyncRoute(async (req, res) => {
  res.json(await AttendanceSheet.find().sort({ updatedAt: -1 }).lean());
}));

/**
 * Attendance-sheet PDFs: saved (uploading a file again replaces it) and the
 * students' names remembered for marking absentees.
 */
app.post("/api/attendance-sheets", upload.array("files"), asyncRoute(async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ errors: ["Choose at least one PDF"] });
  const sheets = [];
  const errors = [];
  const names = {};
  for (const file of req.files) {
    try {
      const parsed = await parseAttendanceSheet(file.buffer, file.originalname);
      await AttendanceSheet.findOneAndUpdate(
        { filename: parsed.filename, examination: parsed.examination },
        { students: parsed.students, warnings: parsed.warnings },
        { upsert: true },
      );
      for (const s of parsed.students) names[s.roll] = s.name;
      sheets.push({ filename: parsed.filename, examination: parsed.examination, rolls: parsed.students.map((s) => s.roll), warnings: parsed.warnings });
    } catch (err) {
      if (!(err instanceof ControlSheetError)) console.error(file.originalname, err);
      errors.push(err instanceof ControlSheetError ? err.message : `${file.originalname}: ${err.message}`);
    }
  }
  if (Object.keys(names).length) {
    await Student.bulkWrite(Object.entries(names).map(([roll, name]) => ({
      updateOne: { filter: { roll }, update: { roll, name }, upsert: true },
    })));
  }
  res.json({ sheets, names, errors });
}));

/** Removing a sheet keeps the names already remembered. */
app.delete("/api/attendance-sheets/:id", asyncRoute(async (req, res) => {
  await AttendanceSheet.findByIdAndDelete(req.params.id);
  res.status(204).end();
}));

// ------------------------------------------------------------------ control sheets

app.get("/api/control-sheets", asyncRoute(async (req, res) => {
  res.json(await ControlSheet.find().sort({ updatedAt: -1 }).lean());
}));

/** Step 1: read the PDFs and return the extracted data for review (nothing saved). */
app.post("/api/control-sheets/preview", upload.array("files"), asyncRoute(async (req, res) => {
  if (!req.files?.length) return res.status(400).json({ errors: ["Choose at least one PDF"] });
  const sheets = [];
  const errors = [];
  for (const file of req.files) {
    try {
      const parsed = await parseControlSheet(file.buffer, file.originalname);
      const existing = await ControlSheet.exists({ filename: parsed.filename, examination: parsed.examination });
      sheets.push({ ...parsed, existing: Boolean(existing) });
    } catch (err) {
      // A bad file (not a PDF, wrong format, totals mismatch) must not stop the others.
      if (!(err instanceof ControlSheetError)) console.error(file.originalname, err);
      errors.push(err instanceof ControlSheetError ? err.message : `${file.originalname}: ${err.message}`);
    }
  }
  res.json({ sheets, errors });
}));

function sheetProblems(s) {
  const problems = [];
  const label = s.filename || "Control sheet";
  for (const key of ["degree", "sem", "scheme", "session", "year"]) {
    if (!String(s[key] ?? "").trim()) problems.push(`${label}: ${key} is missing`);
  }
  if (!["REG", "EX"].includes(s.type)) problems.push(`${label}: type must be REG or EX`);
  if (!Array.isArray(s.subjects) || !s.subjects.length) problems.push(`${label}: no subjects`);
  for (const sub of s.subjects || []) {
    if (!SUBJECT_CODE_RE.test(sub.code)) problems.push(`${label}: bad subject code ${sub.code}`);
    if (!Array.isArray(sub.rolls) || !sub.rolls.length) problems.push(`${label}: ${sub.code} has no roll numbers`);
    else if (sub.rolls.some((r) => !ROLL_RE.test(r))) problems.push(`${label}: ${sub.code} has an invalid roll number`);
    else if (new Set(sub.rolls).size !== sub.rolls.length) problems.push(`${label}: ${sub.code} has duplicate roll numbers`);
  }
  return problems;
}

/** Step 2: save the reviewed control sheets (re-saving the same file replaces it). */
app.post("/api/control-sheets", asyncRoute(async (req, res) => {
  const sheets = req.body.sheets || [];
  if (!sheets.length) return res.status(400).json({ errors: ["Nothing to save"] });
  const problems = sheets.flatMap(sheetProblems);
  if (problems.length) return res.status(400).json({ errors: problems });

  const saved = [];
  for (const s of sheets) {
    const fields = {
      filename: s.filename, examination: s.examination, degree: s.degree, sem: s.sem, scheme: s.scheme,
      session: s.session, year: s.year, type: s.type, warnings: s.warnings || [],
      subjects: s.subjects.map(({ code, name, paper, medium, rolls }) => ({ code, name, paper, medium, rolls })),
    };
    saved.push(await ControlSheet.findOneAndUpdate(
      { filename: s.filename, examination: s.examination }, fields, { new: true, upsert: true, runValidators: true },
    ).lean());
    // Make sure every subject exists in the master list.
    for (const sub of fields.subjects) {
      await Subject.updateOne({ code: sub.code }, { $setOnInsert: { code: sub.code, name: sub.name } }, { upsert: true });
    }
  }
  res.json({ saved });
}));

app.delete("/api/control-sheets/:id", asyncRoute(async (req, res) => {
  await ControlSheet.findByIdAndDelete(req.params.id);
  res.status(204).end();
}));

// ------------------------------------------------------------------ exam days

app.get("/api/exam-days", asyncRoute(async (req, res) => {
  const days = await ExamDay.find({}, { date: 1, shift: 1, start: 1, end: 1, groups: { code: 1, sem: 1, degree: 1, abbr: 1, rolls: 1 }, rooms: { name: 1 }, updatedAt: 1 })
    .sort({ date: -1, shift: 1 }).lean();
  res.json(days.map((d) => ({
    ...d,
    total: d.groups.reduce((n, g) => n + g.rolls.length, 0),
    groups: d.groups.map(({ rolls, ...g }) => g),
  })));
}));

app.get("/api/exam-days/:id", asyncRoute(async (req, res) => {
  const day = await ExamDay.findById(req.params.id).lean();
  if (!day) return res.status(404).json({ errors: ["Exam day not found"] });
  res.json(day);
}));

/** Save the exam day as entered so far (one record per date + shift). */
async function saveDraft(body) {
  const fields = examDayFields(body);
  if (!fields.date || !fields.shift) throw new PlanError(["Choose the exam date and shift before saving"]);
  return ExamDay.findOneAndUpdate({ date: fields.date, shift: fields.shift }, fields, {
    new: true, upsert: true, runValidators: true,
  });
}

/** Remember typed student names and subject codes for next time. */
async function rememberMasters(ctx) {
  const names = ctx.groups.flatMap((g) => g.absent).filter((a) => a.name);
  if (names.length) {
    await Student.bulkWrite(names.map(({ roll, name }) => ({
      updateOne: { filter: { roll }, update: { roll, name }, upsert: true },
    })));
  }
  for (const g of ctx.groups) {
    if (g.abbr && g.paperCode && g.code && g.branch) {
      await Subject.updateOne({ code: g.code }, { abbr: g.abbr, paperCode: g.paperCode, branch: g.branch }, { upsert: true });
    }
  }
}

app.put("/api/exam-days", asyncRoute(async (req, res) => {
  const day = await saveDraft(req.body);
  res.json({ id: day._id, date: day.date, shift: day.shift });
}));

app.delete("/api/exam-days/:id", asyncRoute(async (req, res) => {
  await ExamDay.findByIdAndDelete(req.params.id);
  res.status(204).end();
}));

// ------------------------------------------------------------------ documents

async function sendDocuments(res, ctx, kind) {
  if (kind !== "all") {
    const doc = DOCUMENTS[kind];
    res.set({
      "Content-Type": MIME[doc.ext],
      "Content-Disposition": disposition(fileName(ctx, kind)),
    });
    return res.send(await doc.build(ctx));
  }
  const zip = new JSZip();
  const folder = zip.folder(dateDash(ctx.date));
  for (const k of Object.keys(DOCUMENTS)) folder.file(fileName(ctx, k), await DOCUMENTS[k].build(ctx));
  const name = `${dateDash(ctx.date)} Shift-${ctx.shift}.zip`;
  res.set({ "Content-Type": "application/zip", "Content-Disposition": disposition(name) });
  res.send(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

const validKind = (kind) => kind === "all" || kind in DOCUMENTS;

/** Generate one document (or "all" as a zip) from the form; the exam day is saved too. */
app.post("/api/documents/:kind", asyncRoute(async (req, res) => {
  const { kind } = req.params;
  if (!validKind(kind)) return res.status(404).json({ errors: ["Unknown document"] });
  const ctx = buildContext(req.body, kind); // throws PlanError -> 400
  const day = await saveDraft(req.body);
  await rememberMasters(ctx);
  res.set("X-Exam-Day-Id", String(day._id));
  await sendDocuments(res, ctx, kind);
}));

/** Re-download from a saved exam day. */
app.get("/api/exam-days/:id/download{/:kind}", asyncRoute(async (req, res) => {
  const kind = req.params.kind || "all";
  if (!validKind(kind)) return res.status(404).json({ errors: ["Unknown document"] });
  const day = await ExamDay.findById(req.params.id).lean();
  if (!day) return res.status(404).json({ errors: ["Exam day not found"] });
  await sendDocuments(res, buildContext(plannerInput(day), kind), kind);
}));

// ------------------------------------------------------------------ invigilator duties

const DUTY_DOCUMENTS = {
  letters: { title: "Invigilator Duty Letters", build: buildDutyLetters },
  sign: { title: "Invigilator Duty Sign", build: buildDutySignSheets },
};
const text = (v) => String(v ?? "").trim();
const withoutTitle = (name) => name.replace(/^(dr|prof|mr|mrs|ms|miss|shri|smt|kum)\.?\s+/i, "");

app.get("/api/duties", asyncRoute(async (req, res) => {
  res.json(await Duty.find().sort({ date: 1, shift: 1, name: 1 }).lean());
}));

/** Checked duty from a request body; `id` is the duty being edited (not a clash with itself). */
async function dutyInput(body, id) {
  const duty = { date: text(body.date), shift: text(body.shift), name: text(body.name), department: text(body.department) };
  const errors = [];
  if (!duty.date) errors.push("Choose the date");
  if (!duty.shift) errors.push("Choose the shift");
  if (!duty.name) errors.push("Enter the name of the invigilator");
  if (errors.length) throw new PlanError(errors);
  if (await Duty.exists({ date: duty.date, shift: duty.shift, name: duty.name, ...(id ? { _id: { $ne: id } } : {}) })) {
    throw new PlanError([`${duty.name} already has a duty on ${dateDash(duty.date)} in Shift ${duty.shift}`]);
  }
  return duty;
}

/** Remember the invigilator and the department for the next time. */
async function rememberInvigilator({ name, department }) {
  const faculty = await sameFaculty(name);
  if (!faculty) await Faculty.create({ name, department });
  else if (department && !faculty.department) await Faculty.updateOne({ _id: faculty._id }, { department });
}

app.post("/api/duties", asyncRoute(async (req, res) => {
  const duty = await dutyInput(req.body);
  const saved = await Duty.create(duty);
  await rememberInvigilator(duty);
  res.status(201).json(saved);
}));

app.put("/api/duties/:id", asyncRoute(async (req, res) => {
  const duty = await dutyInput(req.body, req.params.id);
  const saved = await Duty.findByIdAndUpdate(req.params.id, duty, { new: true, runValidators: true }).lean();
  if (!saved) return res.status(404).json({ errors: ["Duty not found"] });
  await rememberInvigilator(duty);
  res.json(saved);
}));

app.delete("/api/duties/:id", asyncRoute(async (req, res) => {
  await Duty.findByIdAndDelete(req.params.id);
  res.status(204).end();
}));

/** Appointment letters (one page per invigilator) or the sign sheet (one row per date and shift) for the chosen duties. */
app.post("/api/duty-documents/:kind", asyncRoute(async (req, res) => {
  const doc = DUTY_DOCUMENTS[req.params.kind];
  if (!doc) return res.status(404).json({ errors: ["Unknown document"] });
  const [duties, shifts, settings] = await Promise.all([
    Duty.find({ _id: { $in: req.body.ids || [] } }).lean(),
    Shift.find().sort({ start: 1 }).lean(),
    Setting.findOne({ key: "main" }).lean(),
  ]);
  const ctx = { session: text(req.body.session), year: text(req.body.year), officer: text(settings?.officer) };
  const errors = [];
  if (!duties.length) errors.push("There are no duties in the list to print");
  if (!ctx.session || !ctx.year) errors.push("Enter the examination session and year");
  if (!ctx.officer) errors.push("Enter the Officer In-Charge name in Settings → Signatories");
  if (errors.length) throw new PlanError(errors);

  // Configured shifts in time order, then any other shift name used in the duties.
  ctx.shifts = shifts.map((s) => ({ name: s.name, start: s.start, end: s.end }));
  for (const d of duties) if (!ctx.shifts.some((s) => s.name === d.shift)) ctx.shifts.push({ name: d.shift });
  const order = (d) => ctx.shifts.findIndex((s) => s.name === d.shift);
  duties.sort((a, b) => a.date.localeCompare(b.date) || order(a) - order(b));

  const byName = new Map();
  for (const d of duties) {
    if (!byName.has(d.name)) byName.set(d.name, { name: d.name, department: "", duties: [] });
    const person = byName.get(d.name);
    person.duties.push(d);
    if (d.department) person.department = d.department;
  }
  ctx.people = [...byName.values()].sort((a, b) => withoutTitle(a.name).localeCompare(withoutTitle(b.name)));

  const first = dateDash(duties[0].date);
  const last = dateDash(duties[duties.length - 1].date);
  const name = `${doc.title} ${first === last ? first : `${first} to ${last}`}.docx`;
  res.set("Content-Type", MIME.docx);
  res.set("Content-Disposition", disposition(name));
  res.send(await doc.build(ctx));
}));

// ------------------------------------------------------------------ client & errors

if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(CLIENT_DIST, "index.html")));
}

app.use((err, req, res, next) => {
  if (err instanceof PlanError) return res.status(400).json({ errors: err.errors });
  if (err?.code === 11000) return res.status(409).json({ errors: ["That entry already exists"] });
  if (err?.name === "ValidationError" || err?.name === "CastError") return res.status(400).json({ errors: [err.message] });
  if (err instanceof multer.MulterError) return res.status(400).json({ errors: [err.message] });
  console.error(err);
  res.status(500).json({ errors: ["Server error: " + err.message] });
});

await mongoose.connect(MONGODB_URI);
await seed();
app.listen(PORT, () => console.log(`Exam portal API on http://localhost:${PORT}`));
