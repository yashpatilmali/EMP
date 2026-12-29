import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { DEFAULT_UNIVERSITY_LINE, defaultCollegeLine, missingDetails } from "@shared/college.js";
import { api, errorList } from "../api.js";
import { useBrand } from "../brand.jsx";
import { CentreFields, CollegeFields, HeadingPreview, LogoField, detail } from "../components/CollegeForm.jsx";
import { StaffPaste, parseStaff } from "../components/StaffPaste.jsx";
import { Card, Errors, Field, Stepper } from "../components/ui.jsx";
import { writeDraft } from "./Generate.jsx";
import { Rooms } from "./Settings.jsx";

/** The steps with the details each one saves; the wizard goes no further than the first one with a required detail missing. */
const STEPS = [
  { label: "College", saves: ["college", "shortName", "place", "headCollege"], needs: ["college", "shortName", "place"] },
  { label: "Centre & letterhead", saves: ["centre", "controlRoom", "headUniversity", "headCollege", "centreName", "collectionCentre"],
    needs: ["centre", "headUniversity", "headCollege", "centreName"] },
  { label: "Classrooms", saves: [], needs: [] },
  { label: "Signatories", saves: ["chief", "officer"], needs: ["chief", "officer"] },
  { label: "Invigilators", saves: [], needs: [] },
  { label: "Finish", saves: [], needs: [] },
];

/** First run: the college enters its details once; the portal and every document use them from then on. */
export default function Setup() {
  const { settings, setSettings } = useBrand();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState({ ...settings, headUniversity: settings.headUniversity || DEFAULT_UNIVERSITY_LINE });
  const [staff, setStaff] = useState(""); // pasted names, not saved yet
  const [roomDraft, setRoomDraft] = useState(false); // a room is being entered and is not added yet
  const [lists, setLists] = useState({ rooms: [], faculty: [] });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);

  // The step is in the address, so that it is kept when the page is reloaded.
  const open = STEPS.findIndex((s) => missingDetails(settings, s.needs).length);
  const step = Math.min(Math.max(Number.parseInt(params.get("step"), 10) || 1, 1), open < 0 ? STEPS.length : open + 1);
  const { saves, needs } = STEPS[step - 1];
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    window.scrollTo(0, 0);
    Promise.all([api.get("/api/rooms"), api.get("/api/faculty")])
      .then(([rooms, faculty]) => setLists({ rooms, faculty })).catch((e) => setErrors(errorList(e)));
  }, [step]);

  function go(to) {
    setErrors([]);
    setParams({ step: String(to) });
  }
  async function run(fn) {
    setBusy(true);
    setErrors([]);
    try {
      await fn();
    } catch (e) {
      setErrors(errorList(e));
    } finally {
      setBusy(false);
    }
  }

  function next() {
    const missing = missingDetails(form, needs);
    if (missing.length) return setErrors(missing);
    if (roomDraft && !window.confirm("The room you are entering is not added yet. Continue without it?")) return;
    run(async () => {
      if (saves.length) {
        const details = Object.fromEntries(saves.map((key) => [key, form[key] ?? ""]));
        // The heading follows the name of the college until it is edited.
        if (step === 1 && [undefined, "", defaultCollegeLine(settings)].includes(details.headCollege)) details.headCollege = defaultCollegeLine(form);
        const saved = await api.put("/api/settings", details);
        setSettings(saved);
        set(Object.fromEntries(saves.map((key) => [key, saved[key]])));
      }
      const people = parseStaff(staff);
      if (people.length) {
        await api.post("/api/faculty/bulk", { people });
        setStaff("");
      }
      go(step + 1);
    });
  }

  const finish = () => run(async () => {
    const saved = await api.post("/api/setup/finish");
    writeDraft(null); // an exam day kept by this browser is from before this college
    navigate("/control-sheets", { replace: true });
    setSettings(saved);
  });

  return (
    <main className="setup">
      <div className="page-title">
        <div>
          <h1>Set up the portal for your college</h1>
          <p className="subtitle">Enter these details once. They appear in the portal and on every document, and can be changed later in Settings.</p>
        </div>
      </div>
      <Stepper steps={STEPS.map((s) => s.label)} current={step} />

      {step === 1 && (
        <Card title="Your college">
          <CollegeFields form={form} set={set} />
          <LogoField />
        </Card>
      )}
      {step === 2 && (
        <Card title="Examination centre and letterhead" subtitle="Printed at the top of the documents and on the papers sent with the answer books.">
          <CentreFields form={form} set={set}>
            <Field label="Collection centre (संकलन केंद्र), optional" wide hint="Where the answer books are sent. Left empty, a line to fill in by hand is printed.">
              <input placeholder="As it is printed on the paper" {...detail(form, set, "collectionCentre")} />
            </Field>
          </CentreFields>
        </Card>
      )}
      {step === 3 && <Rooms onDraft={setRoomDraft} />}
      {step === 4 && (
        <Card title="Signatories" subtitle="Names printed in the signature area of the documents.">
          <div className="fields two">
            <Field label="Chief Invigilator"><input placeholder="Name of the Chief Invigilator" {...detail(form, set, "chief")} /></Field>
            <Field label="Officer In-Charge"><input placeholder="Name of the Officer In-Charge" {...detail(form, set, "officer")} /></Field>
          </div>
        </Card>
      )}
      {step === 5 && (
        <Card title="Invigilators (optional)" subtitle="The staff offered when duties are assigned. You can also add them later in Settings → Invigilators.">
          {lists.faculty.length > 0 && <div className="alert ok">{lists.faculty.length} invigilator{lists.faculty.length === 1 ? " is" : "s are"} in the list. Names already in it are not added again.</div>}
          <StaffPaste text={staff} onChange={setStaff} />
        </Card>
      )}
      {step === 6 && <Review lists={lists} go={go} />}

      <Errors errors={errors} />
      <div className="action-bar">
        {step > 1 && <button disabled={busy} onClick={() => go(step - 1)}>Back</button>}
        {step < STEPS.length
          ? <button className="primary big" disabled={busy} onClick={next}>{busy ? "Saving…" : "Save and continue"}</button>
          : <button className="primary big" disabled={busy} onClick={finish}>{busy ? "Saving…" : "Finish setup"}</button>}
      </div>
    </main>
  );
}

function Review({ lists, go }) {
  const { settings: s, logo } = useBrand();
  const later = (place) => <span className="muted">None yet – add them in Settings → {place}</span>;
  const rows = [
    [1, "College", <><strong>{s.college}</strong> ({s.shortName}), {s.place}</>],
    [1, "Logo", logo ? <img className="logo-small" src={logo} alt="Logo of the college" /> : <span className="muted">None – it can be added in Settings → College</span>],
    [2, "Examination centre", <>{s.centre} · {s.centreName}</>],
    [3, "Classrooms", lists.rooms.length ? lists.rooms.map((r) => r.name).join(", ") : later("Rooms")],
    [4, "Chief Invigilator", s.chief],
    [4, "Officer In-Charge", s.officer],
    [5, "Invigilators", lists.faculty.length ? `${lists.faculty.length} in the list` : later("Invigilators")],
  ];
  return (
    <Card title="Check the details" subtitle="After you finish, the portal opens with your college's name on it.">
      <table className="grid">
        <tbody>
          {rows.map(([step, label, value]) => (
            <tr key={label}>
              <th>{label}</th><td>{value}</td>
              <td className="actions"><button className="link" aria-label={`Change: ${label}`} onClick={() => go(step)}>Change</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <HeadingPreview form={s} />
    </Card>
  );
}
