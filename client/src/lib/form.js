// Client-side shape of an exam day and conversions to/from the server format.
// Groups are keyed ("<controlSheetId>:<subjectCode>") so room counts and
// absentees stay attached to the right subject when the selection changes.

import { defaultAllocation, defaultColumns, pickRolls, roomLayout } from "@shared/planner.js";

export const SEM_ORDER = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

export const DOCUMENTS = [
  {
    kind: "formc", title: "Form-C", file: "Excel",
    about: "Supervisor's diary (परिशिष्ट-क) and the answer-book details sheet – two sheets for each room, a separate pair for each course and scheme in the room (BE CBCS, BE NEP, MBA CBCS, MBA NEW…), and a new pair after every 40 rows (sheets B6-1, B6-2, then B6-1(2), B6-2(2)…).",
  },
  {
    kind: "sp", title: "Seating Plan (SP)", file: "Word",
    about: "Seat-wise roll numbers for each room, one page per room. Empty seats are shaded grey.",
  },
  {
    kind: "cp", title: "Centralized Plan (CP)", file: "Word",
    about: "Roll-number range of each exam in each room, with room-wise and overall totals.",
  },
  {
    kind: "daily", title: "Daily Student Attendance Report", file: "Word",
    about: "Students provided, present and absent (regular and ex-students), with the names of absent students.",
  },
  {
    kind: "duty", title: "Duty Details", file: "Word",
    about: "Invigilator assigned to each room, with the relievers for the shift.",
  },
  {
    kind: "answerbook", title: "Answerbook Details", file: "Word",
    about: "गठ्ठ्यांचे विवरणपत्रक – the statement sent with the sealed answer-book bundles to the central assessment collection centre: one row per subject of the shift, with its bundle and answer-book counts.",
  },
  {
    kind: "abstract", title: "Abstract Slip", file: "Word",
    about: "संक्षेपसूची – the slip pasted on each bundle, one page per subject, with the examination numbers of the absent students and of any answer books sent as malpractice.",
  },
];

/** The tab after the documents: printed from the browser, not downloaded, so it is not one of them. */
export const PRINTS_TAB = {
  kind: "prints", title: "Slips & Posters", file: "Print",
  about: "Bench slips, a notice for the door of each room and direction posters for the corridors, made from the seating of this shift.",
};

export const groupKey = (sheetId, code) => `${sheetId}:${code}`;
export const blankInvigilator = () => ({ name: "", inLieu: "", remarks: "" });

let uidCounter = 0;
export const uid = () => `r${Date.now().toString(36)}${++uidCounter}`;

export function emptyForm(settings, shifts) {
  const first = shifts?.[0];
  return {
    date: "", shift: first?.name || "", start: first?.start || "", end: first?.end || "",
    session: "", year: "", chief: settings?.chief || "", officer: settings?.officer || "",
    // Answer-book dispatch: the centre's own details come from Settings.
    letter: settings?.letter || "", letterDate: "", collectionCentre: settings?.collectionCentre || "",
    centre: settings?.centre || "", centreName: settings?.centreName || "", bundles: {},
    sheets: [], groups: [], rooms: [], absentees: {}, relievers: [],
    columnsFromFarSide: true, // drafts kept before column 1 was the far side have their rooms turned round
  };
}

/** Client form -> request body expected by the server / shared planner. */
export function toBody(form) {
  const keys = form.groups.map((g) => g.key);
  return {
    date: form.date, shift: form.shift, start: form.start, end: form.end,
    session: form.session, year: form.year, chief: form.chief, officer: form.officer,
    groups: form.groups.map(({ key, ...g }) => g),
    rooms: form.rooms.map((r) => ({
      name: r.name, sheet: r.sheet, benches: roomLayout(r).benches,
      alloc: keys.map((k) => Number(r.alloc[k]) || 0),
      picks: keys.map((k) => r.picks?.[k] || ""),
      columns: r.columns.map((col) => keys.map((k) => Number(col[k]) || 0)),
      invigilators: r.invigilators,
    })),
    absentees: Object.fromEntries(keys.map((k, i) => [i, form.absentees[k] || {}])),
    relievers: form.relievers,
    bundles: Object.fromEntries(keys.map((k, i) => [i, form.bundles?.[k] || {}])),
    letter: form.letter, letterDate: form.letterDate, collectionCentre: form.collectionCentre,
    centre: form.centre, centreName: form.centreName,
  };
}

/** Saved exam day -> client form. */
export function fromDay(day) {
  const groups = day.groups.map((g) => ({ ...g, key: groupKey(g.sheetId, g.code) }));
  const keyed = (arr, empty = 0) => Object.fromEntries(groups.map((g, i) => [g.key, arr?.[i] || empty]));
  const absentees = {};
  for (const a of day.absentees || []) {
    const k = groups[a.group]?.key;
    if (k) absentees[k] = { ...absentees[k], [a.roll]: a.name };
  }
  const bundles = {};
  for (const b of day.bundles || []) {
    const k = groups[b.group]?.key;
    if (k) {
      bundles[k] = {
        count: b.count ?? "", answerbooks: b.answerbooks ?? "",
        remark: b.remark || "", malpractice: b.malpractice || "",
        withBranches: b.withBranches || "", copyCase: Boolean(b.copyCase),
      };
    }
  }
  return {
    date: day.date, shift: day.shift, start: day.start, end: day.end, session: day.session, year: day.year,
    chief: day.chief, officer: day.officer, groups, absentees, relievers: day.relievers || [],
    bundles,
    letter: day.letter || "", letterDate: day.letterDate || "", collectionCentre: day.collectionCentre || "",
    centre: day.centre || "", centreName: day.centreName || "",
    rooms: (day.rooms || []).map((r) => {
      const { benches } = roomLayout(r);
      return {
        uid: uid(), name: r.name, sheet: r.sheet, benches, alloc: keyed(r.alloc), picks: keyed(r.picks, ""),
        columns: (r.columns?.length ? r.columns : benches.map(() => [])).map((c) => keyed(c)),
        invigilators: r.invigilators?.length ? r.invigilators : [blankInvigilator()],
      };
    }),
  };
}

/** Rooms of a draft kept by an older version of the page (rows x cols or capacity only, no roll numbers). */
export function withLayout(room) {
  return { ...room, benches: room.benches ?? roomLayout(room).benches, picks: room.picks || {} };
}

/** Number of students a room's roll-number entry selects, or null when it is empty. */
export function pickedCount(spec, group) {
  return spec?.trim() ? pickRolls(spec, group.rolls).rolls.length : null;
}

/** Students of each group not yet given to a room. */
export function unseated(groups, rooms) {
  return Object.fromEntries(groups.map((g) => [
    g.key, g.rolls.length - rooms.reduce((n, r) => n + (Number(r.alloc[g.key]) || 0), 0),
  ]));
}

/** Suggested counts for a room being added: the students not yet seated, in group order, up to its seats. */
export function suggestCounts(groups, rooms, capacity) {
  const left = unseated(groups, rooms);
  let free = capacity;
  return Object.fromEntries(groups.map((g) => {
    const n = Math.max(0, Math.min(left[g.key], free));
    free -= n;
    return [g.key, n];
  }));
}

/** Group key of each seat, column by column (null = empty seat), from a room's seat-column counts. */
export function seatKeys(room, groups) {
  return roomLayout(room).benches.map((n, c) => {
    const keys = groups.flatMap((g) => Array(Math.max(0, Number(room.columns?.[c]?.[g.key]) || 0)).fill(g.key));
    return Array.from({ length: n }, (_, r) => keys[r] ?? null);
  });
}

/** A room with the default seat columns for its current student counts. */
export function withColumns(room, groups) {
  const counts = groups.map((g) => Number(room.alloc[g.key]) || 0);
  let columns;
  try {
    columns = defaultColumns(counts, roomLayout(room));
  } catch {
    columns = Array.from({ length: roomLayout(room).cols }, () => counts.map(() => 0));
  }
  return { ...room, columns: columns.map((col) => Object.fromEntries(groups.map((g, k) => [g.key, col[k]]))) };
}

/**
 * Rooms with students re-distributed in roll order and default seat columns.
 * Counts set by roll numbers chosen for a room are kept.
 */
export function distribute(groups, rooms) {
  const fixed = rooms.map((r) => groups.map((g) => pickedCount(r.picks?.[g.key], g)));
  const { matrix } = defaultAllocation(groups.map((g) => g.rolls.length), rooms.map((r) => roomLayout(r).capacity), fixed);
  return rooms.map((room, i) => withColumns({ ...room, alloc: Object.fromEntries(groups.map((g, k) => [g.key, matrix[i][k]])) }, groups));
}

/** "14:00" -> "2:00 PM" */
export function clock(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm || "";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * Control sheets of the day in the order they were added (or dragged into),
 * including those with no subject chosen yet. Saved days and older drafts have
 * no list: their subjects give the order.
 */
export function sheetOrder(form) {
  const order = [...(form.sheets || [])];
  for (const g of form.groups) if (!order.includes(String(g.sheetId))) order.push(String(g.sheetId));
  return order;
}

/** `list` with the item at `from` moved to `to`. */
export function moveItem(list, from, to) {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

export const dmy = (iso) => (iso ? iso.split("-").reverse().join("-") : "");

const isoDay = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");

/** Local YYYY-MM-DD of a timestamp (e.g. when a control sheet was uploaded). */
export const dayOf = (timestamp) => isoDay(new Date(timestamp));

/** "Today, 08 Oct 2026", "Yesterday, 07 Oct 2026" or "Monday, 05 Oct 2026". */
export function dayLabel(iso) {
  const date = new Date(`${iso}T00:00:00`);
  const ago = Math.round((new Date(`${isoDay(new Date())}T00:00:00`) - date) / 86400000);
  const name = ago === 0 ? "Today" : ago === 1 ? "Yesterday" : date.toLocaleDateString("en-GB", { weekday: "long" });
  return `${name}, ${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}`;
}

/** Items in display order -> [{ day, items }], starting a new group whenever the day changes. */
export function byDay(items, dayOfItem) {
  const days = [];
  for (const item of items) {
    const day = dayOfItem(item);
    if (days[days.length - 1]?.day !== day) days.push({ day, items: [] });
    days[days.length - 1].items.push(item);
  }
  return days;
}
