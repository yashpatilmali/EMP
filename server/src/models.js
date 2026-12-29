import mongoose from "mongoose";
import { MAX_SEAT_COLUMNS, defaultColumns, roomLayout } from "../../shared/planner.js";
import { DEFAULT_FACULTY } from "./defaultFaculty.js";

const { Schema, model } = mongoose;

/** Single document holding portal-wide defaults. */
const settingSchema = new Schema({
  key: { type: String, unique: true },
  chief: { type: String},
  officer: { type: String},
  // The college, entered once in the setup wizard and changed in Settings → College.
  college: { type: String, default: "" }, // e.g. "SSGM College of Engineering"
  shortName: { type: String, default: "" }, // e.g. "SSGMCE"
  place: { type: String, default: "" }, // e.g. "Shegaon"
  headUniversity: { type: String, default: "" }, // first line of the documents' heading
  headCollege: { type: String, default: "" }, // second line, without "CENTRE (0312)", which is added to it
  controlRoom: { type: String, default: "" }, // exam control room printed on the duty letters, e.g. "D 114"
  logoAt: Date, // when the logo was uploaded (see Asset); no date, no logo
  setupDone: { type: Boolean, default: false }, // the setup wizard is shown until it is finished
  // The centre whose papers the templates are: they are left as they are. Off once its details are changed.
  sampleHeadings: { type: Boolean, default: false },
  // Printed on the answer-book dispatch papers; filled in once.
  collectionCentre: { type: String, default: "" }, // संकलन केंद्र, as it is printed
  centre: { type: String, default: "" }, // examination centre number, e.g. "0312"
  centreName: { type: String, default: "" }, // examination centre, as it is printed
  letter: { type: String, default: "" }, // letter number of the dispatch, e.g. "L-21"
});

const TIME = [/^\d{1,2}:\d{2}$/, "enter the time as HH:MM"];

/** Exam shift with its usual timing (the times can still be changed for one exam day). */
const shiftSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true }, // printed as "SHIFT : I"
    start: { type: String, required: true, match: TIME },
    end: { type: String, required: true, match: TIME },
  },
  { timestamps: true },
);

/** Subject master: short name and paper code are not in the control sheets. */
const subjectSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, default: "" },
    abbr: { type: String, default: "" },
    paperCode: { type: String, default: "" },
    branch: { type: String, default: "" ,enum: ["", "CSE", "IT", "EXTC", "ELPO","MBA", "MECH","ASH"]}, // for the branch-wise subjects in the control sheets; "" = not chosen yet
  },
  { timestamps: true },
);

const roomSchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true }, // room number as printed
    sheet: { type: String, required: true, trim: true }, // Form-C sheet code (sheets <code>-1, <code>-2)
    // Benches in each column, column 1 being the one farthest from the entry; seats are numbered down each column in turn.
    benches: {
      type: [{ type: Number, min: 1 }],
      validate: {
        validator: (v) => v.length >= 1 && v.length <= MAX_SEAT_COLUMNS,
        message: `A room has 1 to ${MAX_SEAT_COLUMNS} columns of benches`,
      },
    },
  },
  { timestamps: true },
);

const facultySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true }, // with the title, e.g. "Mr. VAIBHAV ASHOK NAGPURE"
    department: { type: String, default: "", trim: true }, // printed as "Department of <department>"
  },
  { timestamps: true },
);

/** Invigilation duty given to a faculty member, before the exam day itself is prepared. */
const dutySchema = new Schema(
  {
    date: { type: String, required: true, match: [/^\d{4}-\d{2}-\d{2}$/, "choose the date"] }, // YYYY-MM-DD
    shift: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    department: { type: String, default: "", trim: true },
  },
  { timestamps: true },
);
dutySchema.index({ date: 1, shift: 1, name: 1 }, { unique: true });

/** Student names are not in the control sheets; remembered once typed. */
const studentSchema = new Schema(
  {
    roll: { type: String, required: true, unique: true },
    name: { type: String, required: true },
  },
  { timestamps: true },
);

/** A file kept in the database, so that its backup holds everything: the college's logo. */
const assetSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    type: { type: String, required: true }, // "image/png" or "image/jpeg"
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);

/** One uploaded control-sheet PDF, parsed. */
const controlSheetSchema = new Schema(
  {
    filename: String,
    examination: String,
    degree: String,
    sem: String,
    scheme: String,
    session: String,
    year: String,
    type: { type: String, enum: ["REG", "EX"] },
    subjects: [{ _id: false, code: String, name: String, paper: String, medium: String, rolls: [String] }],
    warnings: [String],
  },
  { timestamps: true },
);

/** One uploaded attendance-sheet PDF and the students it lists (their names are also kept as Students). */
const attendanceSheetSchema = new Schema(
  {
    filename: String,
    examination: String,
    students: [{ _id: false, roll: String, name: String }],
    warnings: [String],
  },
  { timestamps: true },
);

const groupSchema = new Schema(
  {
    sheetId: { type: Schema.Types.ObjectId, ref: "ControlSheet" },
    degree: String,
    sem: String,
    scheme: String,
    type: String,
    code: String,
    name: String,
    abbr: String,
    paperCode: String,
    branch: String,
    rolls: [String],
  },
  { _id: false },
);

const examRoomSchema = new Schema(
  {
    name: String,
    sheet: String,
    benches: [Number],
    rows: Number, // exam days saved before benches per column: rows x cols
    cols: Number,
    capacity: Number, // exam days saved before rows/cols: 5 columns
    alloc: [Number],
    picks: [String], // roll numbers chosen for the room, per group ("" = next in roll order)
    columns: [[Number]],
    invigilators: [{ _id: false, name: String, inLieu: String, remarks: String }],
  },
  { _id: false },
);

/** Everything entered for one exam date + shift; documents are rebuilt from it. */
const examDaySchema = new Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD
    shift: { type: String, required: true },
    start: String,
    end: String,
    session: String,
    year: String,
    chief: String,
    officer: String,
    groups: [groupSchema],
    rooms: [examRoomSchema],
    absentees: [{ _id: false, group: Number, roll: String, name: String }],
    relievers: [String],
    // Answer-book bundles sent to the collection centre, one entry per subject.
    bundles: [{ _id: false, group: Number, count: Number, answerbooks: Number, remark: String, malpractice: String,
      withBranches: String, copyCase: Boolean }],
    letter: String, // letter number of the dispatch, e.g. "L-21"
    letterDate: String, // YYYY-MM-DD
    collectionCentre: String, // संकलन केंद्र, as it is printed
    centre: String, // examination centre number, e.g. "0312"
    centreName: String,
  },
  { timestamps: true },
);
examDaySchema.index({ date: 1, shift: 1 }, { unique: true });

export const Setting = model("Setting", settingSchema);
export const Asset = model("Asset", assetSchema);
export const Subject = model("Subject", subjectSchema);
export const Shift = model("Shift", shiftSchema);
export const Room = model("Room", roomSchema);
export const Faculty = model("Faculty", facultySchema);
/** Faculty names compared without the title's dot, spacing or case: "Mr. A  B" and "MR A B" are one person. */
export const facultyKey = (name) => String(name ?? "").toUpperCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();
export const Duty = model("Duty", dutySchema);
export const Student = model("Student", studentSchema);
export const ControlSheet = model("ControlSheet", controlSheetSchema);
export const AttendanceSheet = model("AttendanceSheet", attendanceSheetSchema);
export const ExamDay = model("ExamDay", examDaySchema);

/** Defaults agreed for the first-year CBCS subjects (editable in the portal). */
const DEFAULT_SUBJECTS = [
  ["11945", "ENGINEERING MATHEMATICS-I", "M-I", "1A1"],
  ["11946", "ENGINEERING PHYSICS", "EP", "1A2"],
  ["11947", "ENGINEERING MECHANICS", "EM", "1A3"],
  ["11948", "COMPUTER PROGRAMMING", "CP", "1A4"],
  ["11949", "ENGINEERING MATHEMATICS-II", "M-II", "1B1"],
  ["11950", "ENGINEERING CHEMISTRY", "EC", "1B2"],
  ["11951", "BASIC ELECTRICAL ENGINEERING", "BEE", "1B3"],
  ["11952", "ENGINEERING GRAPHICS", "EG", "1B4"],
];

/** Shift I as in the 02-05-2026 sample; Shift II is a starting point to edit in Settings. */
const DEFAULT_SHIFTS = [["I", "09:00", "12:00"], ["II", "14:00", "17:00"]];

/** The centre the portal was first made for, whose papers the templates are. */
const FIRST_CENTRE = {
  college: "SSGM College of Engineering", shortName: "SSGMCE", place: "Shegaon", centre: "0312",
  headUniversity: "SGB AMRAVATI UNIVERSITY, AMRAVATI", headCollege: "SSGM COLLEGE OF ENGINEERING, SHEGAON", controlRoom: "D 114",
};

export async function seed() {
  // A new database is a new college: it enters its own details in the setup wizard, and the steps
  // below that belong to the first centre's database are marked as done.
  await Setting.updateOne(
    { key: "main" },
    { $setOnInsert: { key: "main", setupDone: false, columnsFromFarSide: true, defaultFacultyAdded: true } },
    { upsert: true, strict: false },
  );
  // A database from before the setup wizard is the first centre's: its details are known, so it does not see
  // the wizard, and its papers stay as they are.
  const first = await Setting.collection.findOne({ key: "main", setupDone: { $exists: false } });
  if (first) {
    const missing = Object.entries(FIRST_CENTRE).filter(([key]) => !first[key]);
    await Setting.collection.updateOne({ _id: first._id }, { $set: { ...Object.fromEntries(missing), setupDone: true, sampleHeadings: true } });
  }
  if (!(await Shift.estimatedDocumentCount())) {
    // Shifts used to be a list inside the settings document.
    const old = (await Setting.collection.findOne({ key: "main" }))?.shifts?.filter((x) => x.shift && x.start && x.end) || [];
    await Shift.insertMany(old.length
      ? old.map((x) => ({ name: x.shift, start: x.start, end: x.end }))
      : DEFAULT_SHIFTS.map(([name, start, end]) => ({ name, start, end })));
  }
  await Setting.collection.updateOne({ key: "main" }, { $unset: { shifts: "" } });
  if (!(await Subject.estimatedDocumentCount())) {
    await Subject.insertMany(DEFAULT_SUBJECTS.map(([code, name, abbr, paperCode, branch]) => ({ code, name, abbr, paperCode, branch })));
  }
  // Rooms were rows x cols before each column had its own number of benches.
  for (const r of await Room.collection.find({ benches: { $exists: false } }).toArray()) {
    await Room.collection.updateOne({ _id: r._id }, { $set: { benches: roomLayout(r).benches }, $unset: { rows: "", cols: "" } });
  }
  // Columns used to be entered starting at the entry; column 1 is now the one farthest from it, so
  // students fill the room from the far side. Rooms saved before are turned round once to keep their
  // shape, and the seat columns of saved exam days are laid out again from the far side.
  const turned = await Setting.collection.updateOne({ key: "main", columnsFromFarSide: { $ne: true } }, { $set: { columnsFromFarSide: true } });
  if (turned.modifiedCount) {
    for (const r of await Room.collection.find().toArray()) {
      await Room.collection.updateOne({ _id: r._id }, { $set: { benches: [...roomLayout(r).benches].reverse() } });
    }
    for (const day of await ExamDay.collection.find({ "rooms.0": { $exists: true } }).toArray()) {
      const rooms = day.rooms.map((r) => {
        const layout = roomLayout({ benches: [...roomLayout(r).benches].reverse() });
        let columns;
        try {
          columns = defaultColumns((r.alloc || []).map(Number), layout);
        } catch {
          columns = [...(r.columns || [])].reverse(); // more students than seats: keep them where they were
        }
        return { ...r, benches: layout.benches, columns };
      });
      await ExamDay.collection.updateOne({ _id: day._id }, { $set: { rooms } });
    }
  }
  // The centre's faculty, added once to the invigilator list (names already there are not repeated);
  // a name removed or changed afterwards in Settings stays that way.
  const facultyAdded = await Setting.collection.updateOne({ key: "main", defaultFacultyAdded: { $ne: true } }, { $set: { defaultFacultyAdded: true } });
  if (facultyAdded.modifiedCount) {
    const have = new Set((await Faculty.find({}, { name: 1 }).lean()).map((f) => facultyKey(f.name)));
    const missing = DEFAULT_FACULTY.filter((name) => !have.has(facultyKey(name)));
    if (missing.length) await Faculty.insertMany(missing.map((name) => ({ name })));
  }
  // Rooms are entered by the user in Settings.
}
