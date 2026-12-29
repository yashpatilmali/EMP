// The college's own details, entered once in the setup wizard and changed in
// Settings → College: shared by the server (validation, documents) and the
// React client (wizard, preview, sidebar, printed notices).

/** What the portal needs before it is used, and what each detail is called in the messages. */
const REQUIRED = {
  college: "name of the college",
  shortName: "short name",
  place: "place",
  centre: "centre code",
  headUniversity: "university line of the heading",
  headCollege: "college line of the heading",
  centreName: "examination centre name",
  chief: "Chief Invigilator name",
  officer: "Officer In-Charge name",
};

const str = (v) => String(v ?? "").trim();

/** "Enter the …" for each of the required details (or of those given) that is empty. */
export const missingDetails = (settings, keys = Object.keys(REQUIRED)) =>
  keys.filter((key) => !str(settings?.[key])).map((key) => `Enter the ${REQUIRED[key]}`);

/** "SSGM College of Engineering, Shegaon"; the place is not repeated when the name already ends with it. */
export function fullName({ college, place } = {}) {
  const [name, town] = [str(college), str(place)];
  if (!town || name.toLowerCase().endsWith(town.toLowerCase())) return name;
  return [name, town].filter(Boolean).join(", ");
}

/** The heading suggested for the documents, which print it in capitals. */
export const DEFAULT_UNIVERSITY_LINE = "SGB AMRAVATI UNIVERSITY, AMRAVATI";
export const defaultCollegeLine = (settings) => fullName(settings).toUpperCase();

/** The heading of the documents: the university, then the college with its centre code. */
export const headingLines = (s) => [str(s.headUniversity), `${str(s.headCollege)} CENTRE (${str(s.centre)})`];
