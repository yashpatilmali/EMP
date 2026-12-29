// Seating logic shared by the server (validation, documents) and the React
// client (instant defaults): split exam groups into rooms, lay students out
// in the seating-plan columns and build the context every document uses.

export const SEAT_COLUMNS = 5; // the SP template has 5 column pairs (Seat No + Roll No); the default

export class PlanError extends Error {
  constructor(errors) {
    super(errors.join("; "));
    this.errors = errors;
  }
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const int = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? 0 : n;
};

// ------------------------------------------------------------------ defaults

export const MAX_SEAT_COLUMNS = 10; // more Seat No + Roll No pairs do not fit across the SP page

/**
 * Seats of a room: the number of benches in each column, column 1 being the
 * one farthest from the entry (the entry is beside the last column); seats are
 * numbered down column 1, then column 2, and so on, so students fill the room
 * from the far side towards the door. Rooms saved before that are `rows` x
 * `cols` (or only a capacity: 5 columns).
 */
export function roomLayout(room) {
  let benches = (room?.benches || []).map((b) => Math.max(0, int(b)));
  if (!benches.length) {
    const cols = int(room?.cols) || SEAT_COLUMNS;
    const rows = int(room?.rows) || Math.ceil(Math.max(int(room?.capacity), 0) / cols);
    benches = rows > 0 ? Array.from({ length: cols }, () => rows) : [];
  }
  return { benches, cols: benches.length, rows: Math.max(0, ...benches), capacity: sum(benches) };
}

export const columnCapacities = (layout) => layout.benches;

/** Seat number of the first bench of each column. */
export const firstSeats = (benches) => benches.map((_, c) => sum(benches.slice(0, c).map(int)) + 1);

/**
 * Fill rooms in order with groups in order (roll-number order). `fixed[r][g]`
 * is a count already set by roll numbers chosen for that room; those cells are
 * kept and the remaining students fill the other cells.
 */
export function defaultAllocation(groupSizes, capacities, fixed = []) {
  const isFixed = (r, g) => fixed[r]?.[g] != null;
  const remaining = groupSizes.map((n, g) => n - sum(capacities.map((_, r) => (isFixed(r, g) ? fixed[r][g] : 0))));
  const matrix = capacities.map((capacity, r) => {
    let cap = capacity - sum(groupSizes.map((_, g) => (isFixed(r, g) ? fixed[r][g] : 0)));
    return remaining.map((left, g) => {
      if (isFixed(r, g)) return fixed[r][g];
      const take = Math.max(0, Math.min(left, cap));
      remaining[g] -= take;
      cap -= take;
      return take;
    });
  });
  return { matrix, unplaced: sum(remaining) };
}

/**
 * Roll numbers chosen for a room, e.g. "22BO112337-22BO112400, 23BO110725":
 * the group's rolls in those ranges and that list, in control-sheet order.
 */
export function pickRolls(spec, rolls) {
  const errors = [];
  const chosen = new Set();
  const parts = String(spec ?? "").toUpperCase().replace(/\s*-\s*/g, "-").split(/[,;\s]+/).filter(Boolean);
  for (const part of parts) {
    const [from, to = from, extra] = part.split("-");
    if (extra !== undefined || !from || !to) {
      errors.push(`'${part}' is not a roll number or a range like FIRST-LAST`);
      continue;
    }
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    const hits = rolls.filter((r) => r >= lo && r <= hi);
    if (!hits.length) errors.push(from === to ? `roll ${from} is not in this subject's list` : `no roll numbers between ${lo} and ${hi}`);
    for (const r of hits) chosen.add(r);
  }
  return { rolls: rolls.filter((r) => chosen.has(r)), errors };
}

/** "A - B" for each run of consecutive rolls (control-sheet order), comma separated. */
function rollRanges(rolls, all) {
  const pos = new Map(all.map((r, i) => [r, i]));
  const runs = [];
  for (const r of rolls) {
    const last = runs[runs.length - 1];
    if (last && pos.get(r) === pos.get(last[1]) + 1) last[1] = r;
    else runs.push([r, r]);
  }
  if (runs.length === 1) return `${runs[0][0]} - ${runs[0][1]}`;
  return runs.map(([a, b]) => (a === b ? a : `${a} - ${b}`)).join(", ");
}

function sequentialColumns(counts, colCaps) {
  const columns = colCaps.map(() => counts.map(() => 0));
  const left = [...colCaps];
  let c = 0;
  counts.forEach((count, g) => {
    let n = count;
    while (n > 0) {
      while (c < colCaps.length && left[c] === 0) c++;
      if (c >= colCaps.length) throw new PlanError(["Not enough seats in the room"]);
      const take = Math.min(n, left[c]);
      columns[c][g] += take;
      left[c] -= take;
      n -= take;
    }
  });
  return columns;
}

/**
 * Students laid out column by column, starting with column 1 (the side opposite
 * the entry): a column is filled to its last bench before the next one is
 * started, exam groups one after another in order, so a group carries on in
 * the column where the previous one ended, e.g. 24 + 11 students in 5 columns
 * of 14 benches -> 14 | 10 + 4 | 7 | 0 | 0.
 */
export function defaultColumns(counts, layout) {
  const total = sum(counts);
  if (total > layout.capacity) throw new PlanError([`${total} students do not fit in ${layout.capacity} seats`]);
  return sequentialColumns(counts, columnCapacities(layout));
}

// ------------------------------------------------------------------ labels

export const examLabel = (g) => `${g.degree} SEM-${g.sem} (${g.branch} ${g.scheme})`; // BE SEM-I (CBCS)
export const examLines = (g) => [`${g.degree} SEM-${g.sem}`, `(${g.branch} ${g.scheme})`];
export const subjectKey = (g) => `${g.abbr}|${g.paperCode}|${g.code}|${g.branch}`;

/**
 * The exam as the abstract slip's "शाखा" line names it, from the control sheet:
 * "BE I SEM  MECH ( CBCS) BACKLOG". The word order is the sample's own, and an
 * ex-student (EX) sheet is marked BACKLOG, as the sample's is.
 */
export const slipBranch = (g) =>
  `${g.degree} ${g.sem} SEM  ${g.branch} ( ${g.scheme})${g.type === "EX" ? " BACKLOG" : ""}`;

// ------------------------------------------------------------------ context

const TIME_RE = /^\d{1,2}:\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHEET_BAD = /[[\]:*?/\\]/;

/** What each document needs besides the date, time, session and subjects. */
export const DOCUMENT_NEEDS = {
  formc: { rooms: true, sheetCode: true },
  sp: { rooms: true, seats: true },
  cp: { rooms: true, signatories: true },
  daily: { absentees: true, signatories: true },
  duty: { rooms: true, invigilators: true, signatories: true },
  // The answer-book bundle papers go to the collection centre: the bundle statement
  // lists every subject of the shift, the abstract slip is one page per bundle.
  answerbook: { bundles: true, absentees: true },
  abstract: { bundles: true, absentees: true },
  // Bench slips, door notices and corridor posters, printed from the browser (see benchSlips).
  prints: { rooms: true, seats: true },
};
const ALL_NEEDS = Object.assign({}, ...Object.values(DOCUMENT_NEEDS));

const str = (v) => String(v ?? "").trim();

function readGroups(data, need, errors) {
  const groups = (data.groups || []).map((g, index) => {
    const group = {
      index,
      degree: str(g.degree), sem: str(g.sem), scheme: str(g.scheme),
      type: str(g.type) || "EX",
      code: str(g.code), abbr: str(g.abbr), paperCode: str(g.paperCode), branch: str(g.branch),
      name: str(g.name), // the subject as the control sheet names it, for the abstract slip
      rolls: [...(g.rolls || [])],
    };
    const label = `${examLabel(group)} ${group.code}`;
    for (const [key, name] of [
      ["degree", "exam"], ["sem", "semester"], ["scheme", "scheme"], ["code", "subject code"],
      ["abbr", "subject short name"], ["paperCode", "paper code"], ["branch", "branch"]
    ]) {
      if (!group[key]) errors.push(`${label}: enter the ${name}`);
    }
    if (!["REG", "EX"].includes(group.type)) errors.push(`${label}: type must be REG or EX`);
    if (!group.rolls.length) errors.push(`${label}: no roll numbers`);
    if (new Set(group.rolls).size !== group.rolls.length) errors.push(`${label}: duplicate roll numbers`);

    const absent = (data.absentees || {})[index] || {};
    const rollSet = new Set(group.rolls);
    if (need.absentees) {
      for (const [roll, name] of Object.entries(absent)) {
        if (!rollSet.has(roll)) errors.push(`${label}: absent roll ${roll} is not in this group`);
        else if (!str(name)) errors.push(`${label}: enter the name of absent student ${roll}`);
      }
    }
    // Ordered like the control sheet.
    group.absent = group.rolls.filter((r) => r in absent).map((r) => ({ roll: r, name: str(absent[r]) }));

    // ---- answer-book bundle sent to the collection centre
    const bundle = (data.bundles || {})[index] || {};
    // Bundles of this subject: one by default; the answer books in them are the students present.
    group.bundles = Math.max(1, int(bundle.count) || 1);
    group.answerbooks = bundle.answerbooks === "" || bundle.answerbooks == null
      ? group.rolls.length - group.absent.length
      : Math.max(0, int(bundle.answerbooks));
    // Bundle code written on the gathha; numbered from the letter number unless it is typed in.
    group.remark = str(bundle.remark) || bundleCode(data.letter, index);
    // Answer books sent to the university as malpractice (गैरप्रकार); blank unless there are any.
    group.malpractice = str(bundle.malpractice)
      .split(/[,;\s]+/).map((r) => r.toUpperCase()).filter(Boolean);
    // The other branches writing this paper, printed under the paper code in the
    // statement ("6ME05" over "ELPO+EXTC"); blank when the paper is of one branch only.
    group.withBranches = str(bundle.withBranches).toUpperCase().replace(/\s*\+\s*/g, "+");
    // A bundle of answer books held back as a copy case, listed under the exam name.
    group.copyCase = Boolean(bundle.copyCase);
    if (need.bundles) {
      for (const roll of group.malpractice) {
        if (!rollSet.has(roll)) errors.push(`${label}: malpractice roll ${roll} is not in this group`);
      }
      if (group.answerbooks > group.rolls.length) {
        errors.push(`${label}: ${group.answerbooks} answer books is more than the ${group.rolls.length} students`);
      }
    }
    return group;
  });
  if (!groups.length) errors.push("Choose the subject of the day in Step 2");
  return groups;
}

function placeRooms(data, groups, need, errors) {
  const roomsIn = data.rooms || [];
  if (!roomsIn.length) {
    errors.push("Add at least one examination room");
    return [];
  }
  const names = new Set();
  const sheets = new Set();
  const labels = roomsIn.map((r, i) => str(r.name) || `Room ${i + 1}`);
  const layouts = roomsIn.map(roomLayout);
  roomsIn.forEach((r, i) => {
    const name = str(r.name);
    const sheet = str(r.sheet);
    const label = labels[i];
    if (!name) errors.push(`${label}: enter the room number`);
    else if (names.has(name)) errors.push(`${label}: room listed twice`);
    names.add(name);
    if (need.sheetCode) {
      // Sheets are named <code>-1, <code>-2, then <code>-1(2) … for more Form-Cs: 31 characters at most.
      if (!sheet || SHEET_BAD.test(sheet) || sheet.length > 25) {
        errors.push(`${label}: Form-C sheet code must be 1-25 characters without / \\ [ ] : * ?`);
      } else if (sheets.has(sheet.toUpperCase())) {
        errors.push(`${label}: Form-C sheet code '${sheet}' is used twice`);
      }
      sheets.add(sheet.toUpperCase());
    }
    const { benches } = layouts[i];
    if (!benches.length) errors.push(`${label}: enter the benches in each column of the room`);
    else if (benches.length > MAX_SEAT_COLUMNS) errors.push(`${label}: at most ${MAX_SEAT_COLUMNS} columns fit on the seating plan`);
    else if (benches.includes(0)) errors.push(`${label}: enter the benches in column ${benches.indexOf(0) + 1}`);
    if (need.invigilators && !(r.invigilators || []).some((inv) => str(inv.name))) {
      errors.push(`${label}: enter at least one invigilator`);
    }
  });

  // Roll numbers chosen by hand for a room (picked[room][group], null = take the next in roll order).
  const picked = roomsIn.map((r, i) => groups.map((g) => {
    const spec = str((r.picks || [])[g.index]);
    if (!spec) return null;
    const res = pickRolls(spec, g.rolls);
    for (const e of res.errors) errors.push(`${labels[i]}, ${examLabel(g)} ${g.code}: ${e}`);
    return res.rolls;
  }));
  for (const g of groups) {
    const owner = new Map();
    roomsIn.forEach((_, i) => {
      for (const roll of picked[i][g.index] || []) {
        if (owner.has(roll)) errors.push(`${examLabel(g)} ${g.code}: roll ${roll} is chosen for both ${owner.get(roll)} and ${labels[i]}`);
        else owner.set(roll, labels[i]);
      }
    });
  }

  const allocOf = (i, g) => (picked[i][g] ? picked[i][g].length : int((roomsIn[i].alloc || [])[g]));
  for (const g of groups) {
    const seated = sum(roomsIn.map((_, i) => allocOf(i, g.index)));
    if (seated !== g.rolls.length) {
      errors.push(`${examLabel(g)} ${g.code}: ${seated} of ${g.rolls.length} students placed in rooms`);
    }
  }
  if (errors.length) return [];

  // ---- distribute roll numbers to rooms and seats (roll-number order)
  const free = groups.map((g) => {
    const taken = new Set(picked.flatMap((p) => p[g.index] || []));
    return g.rolls.filter((r) => !taken.has(r));
  });
  const pointer = groups.map(() => 0);
  const rooms = [];
  roomsIn.forEach((r, i) => {
    const layout = layouts[i];
    const alloc = groups.map((g) => allocOf(i, g.index));
    const label = labels[i];
    if (alloc.some((n) => n < 0)) {
      errors.push(`${label}: counts cannot be negative`);
      return;
    }
    if (sum(alloc) > layout.capacity) {
      errors.push(`${label}: ${sum(alloc)} students exceed the ${layout.capacity} seats`);
      return;
    }

    const roomGroups = [];
    const roomRolls = {};
    for (const g of groups) {
      const n = alloc[g.index];
      if (!n) continue;
      let rolls = picked[i][g.index];
      if (!rolls) {
        rolls = free[g.index].slice(pointer[g.index], pointer[g.index] + n);
        pointer[g.index] += n;
      }
      roomGroups.push({ group: g, rolls, rollRange: rollRanges(rolls, g.rolls) });
      roomRolls[g.index] = [...rolls];
    }

    let seats = null;
    let seatGroups = null; // the exam group of each occupied seat, column by column
    if (need.seats) {
      const rawColumns = r.columns && r.columns.length ? r.columns : defaultColumns(alloc, layout);
      if (rawColumns.length !== layout.cols) {
        errors.push(`${label}: seating plan needs ${layout.cols} columns`);
        return;
      }
      const columns = rawColumns.map((col) => groups.map((g) => int(col[g.index])));
      const colCaps = columnCapacities(layout);
      for (const g of groups) {
        const placed = sum(columns.map((col) => col[g.index]));
        if (placed !== alloc[g.index]) {
          errors.push(`${label}: seat columns hold ${placed} students of ${examLabel(g)} ${g.code}, the room has ${alloc[g.index]}`);
        }
      }
      columns.forEach((col, c) => {
        if (col.some((n) => n < 0)) errors.push(`${label}: column ${c + 1} has a negative count`);
        if (sum(col) > colCaps[c]) errors.push(`${label}: column ${c + 1} has ${sum(col)} students but only ${colCaps[c]} seats`);
      });
      if (errors.length) return;

      seats = columns.map((col, c) => {
        const list = [];
        for (const g of groups) for (let k = 0; k < col[g.index]; k++) list.push(roomRolls[g.index].shift());
        while (list.length < layout.benches[c]) list.push(null);
        return list;
      });
      seatGroups = columns.map((col) => groups.flatMap((g) => Array(col[g.index]).fill(g)));
    }

    rooms.push({
      name: label,
      sheet: str(r.sheet),
      ...layout,
      groups: roomGroups,
      count: sum(alloc),
      seats,
      seatGroups,
      invigilators: (r.invigilators || [])
        .filter((inv) => str(inv.name))
        .map((inv) => ({ name: str(inv.name), inLieu: str(inv.inLieu), remarks: str(inv.remarks) })),
    });
  });
  return rooms;
}

/**
 * Validate the exam-day input for one document (or "all") and build the
 * context the document generators use. Throws PlanError with every problem.
 *
 * data = { date, start, end, shift, session, year, chief, officer,
 *          groups: [{degree, sem, scheme, type, code, abbr, paperCode,branch , rolls}],
 *          rooms: [{name, sheet, benches: [n per column], alloc: [n per group], picks: [roll numbers per group],
 *                   columns: [[n per group] per column], invigilators: [{name, inLieu, remarks}]}],
 *          absentees: {groupIndex: {roll: name}}, relievers: [name],
 *          bundles: {groupIndex: {count, answerbooks, remark, malpractice}},
 *          letter, letterDate, collectionCentre, centre, centreName }
 */
export function buildContext(data, kind = "all") {
  const need = kind === "all" ? ALL_NEEDS : DOCUMENT_NEEDS[kind];
  if (!need) throw new PlanError([`Unknown document '${kind}'`]);
  const errors = [];

  if (!DATE_RE.test(str(data.date))) errors.push("Choose the exam date");
  if (!TIME_RE.test(str(data.start)) || !TIME_RE.test(str(data.end))) errors.push("Choose the shift (its start and end time are set in Settings → Shifts)");
  for (const [key, label] of [["shift", "shift"], ["session", "session (Summer / Winter)"], ["year", "year"]]) {
    if (!str(data[key])) errors.push(`Enter the ${label}`);
  }
  if (need.signatories) {
    if (!str(data.chief)) errors.push("Enter the Chief Invigilator name");
    if (!str(data.officer)) errors.push("Enter the Officer In-Charge name");
  }

  const groups = readGroups(data, need, errors);
  const rooms = need.rooms && groups.length ? placeRooms(data, groups, need, errors) : [];
  if (errors.length) throw new PlanError(errors);

  return {
    date: str(data.date),
    start: str(data.start),
    end: str(data.end),
    shift: str(data.shift),
    session: str(data.session),
    year: str(data.year),
    chief: str(data.chief),
    officer: str(data.officer),
    groups,
    rooms,
    relievers: (data.relievers || []).map(str).filter(Boolean),
    total: sum(groups.map((g) => g.rolls.length)),
    // Answer-book dispatch: left empty on the papers when it is not filled in.
    letter: str(data.letter),
    letterDate: str(data.letterDate),
    collectionCentre: str(data.collectionCentre),
    centre: str(data.centre),
    centreName: str(data.centreName),
    bundleTotal: sum(groups.map((g) => g.bundles)),
  };
}

/**
 * Bundle code written on a subject's gathha and in the statement's remark
 * column: the letter number and the subject's place in the list, e.g. letter
 * "L-21" -> L21-01, L21-02… It is used only when none was typed in.
 */
export function bundleCode(letter, index) {
  const tag = str(letter).replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  return tag ? `${tag}-${String(index + 1).padStart(2, "0")}` : "";
}

/** Problems still blocking each document: { formc: [...], sp: [...], ... }. */
export function checkDocuments(data) {
  return Object.fromEntries(Object.keys(DOCUMENT_NEEDS).map((kind) => {
    try {
      buildContext(data, kind);
      return [kind, []];
    } catch (err) {
      return [kind, err instanceof PlanError ? err.errors : [err.message]];
    }
  }));
}

// ------------------------------------------------------------------ slips and posters

/**
 * The bench slips of each room, one for every student in seat order: [{ room, slips: [{ seat, column,
 * roll, group }] }]. `ctx` is that of "prints"; the seats are the ones of the seating plan (SP).
 */
export function benchSlips(ctx) {
  return ctx.rooms.map((room) => {
    const first = firstSeats(room.benches);
    const slips = room.seatGroups.flatMap((groups, c) => groups.map((group, r) => (
      { seat: first[c] + r, column: c + 1, roll: room.seats[c][r], group })));
    return { room, slips };
  });
}

/**
 * One corridor poster for each exam of the shift, in their order, with the rooms it is written in:
 * [{ exam: "BE SEM-I", rooms: [{ name, groups: [{ group, rolls, rollRange }] }] }]. The branches and
 * schemes of a semester share its poster, and each room lists the ones that sit there.
 */
export function directionPosters(ctx) {
  const examOf = (g) => `${g.degree} SEM-${g.sem}`;
  return [...new Set(ctx.groups.map(examOf))].map((exam) => ({
    exam,
    rooms: ctx.rooms
      .map((room) => ({ name: room.name, groups: room.groups.filter((rg) => examOf(rg.group) === exam) }))
      .filter((room) => room.groups.length),
  }));
}
