// The college's details, filled in by the setup wizard and changed in Settings → College.

import { useRef, useState } from "react";
import { headingLines } from "@shared/college.js";
import { api, errorList } from "../api.js";
import { useBrand } from "../brand.jsx";
import { Errors, Field } from "./ui.jsx";

const LOGO_MB = 1;

/** Input properties for one detail of the form; `set` takes the changed details. */
export const detail = (form, set, key) => ({ value: form[key] ?? "", onChange: (e) => set({ [key]: e.target.value }) });

export function CollegeFields({ form, set }) {
  return (
    <div className="fields two">
      <Field label="Name of the college" wide hint="As it is written in letters, without the place">
        <input placeholder="e.g. SSGM College of Engineering" {...detail(form, set, "college")} />
      </Field>
      <Field label="Short name" hint="Shown in the portal, on the bench slips and on the duty sign sheet">
        <input placeholder="e.g. SSGMCE" {...detail(form, set, "shortName")} />
      </Field>
      <Field label="Place"><input placeholder="e.g. Shegaon" {...detail(form, set, "place")} /></Field>
    </div>
  );
}

export function CentreFields({ form, set, children }) {
  return (
    <>
      <div className="fields two">
        <Field label="Centre code" hint="The university's number of your examination centre">
          <input placeholder="e.g. 0312" {...detail(form, set, "centre")} />
        </Field>
        <Field label="Exam control room (optional)" hint="Printed on the invigilators' appointment letters">
          <input placeholder="e.g. D 114" {...detail(form, set, "controlRoom")} />
        </Field>
        <Field label="Heading, first line (university)" wide><input {...detail(form, set, "headUniversity")} /></Field>
        <Field label="Heading, second line (college)" wide hint="“CENTRE” and the centre code are added to it">
          <input {...detail(form, set, "headCollege")} />
        </Field>
        <Field label="Examination centre name in Marathi" wide hint="Printed as परीक्षा केंद्र (नाव) on the statement sent with the answer books">
          <input placeholder="e.g. श्री संत गजानन महाराज अभियांत्रिकी महाविद्यालय शेगांव" {...detail(form, set, "centreName")} />
        </Field>
        {children}
      </div>
      <HeadingPreview form={form} />
    </>
  );
}

/** The heading as it is printed on the seating plans, the attendance report and the duty details. */
export function HeadingPreview({ form }) {
  const [university, college] = headingLines({ ...form, headCollege: form.headCollege || "…", centre: form.centre || "…" });
  return (
    <figure className="heading-preview">
      <figcaption className="label">Heading of the documents</figcaption>
      <p>{university || "…"}</p>
      <p>{college}</p>
      <p><strong>THEORY EXAMINATION – SUMMER 2026</strong></p>
    </figure>
  );
}

/** The logo, saved as soon as a picture is chosen. */
export function LogoField() {
  const { logo, setSettings } = useBrand();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);

  async function run(send) {
    setBusy(true);
    setErrors([]);
    try {
      setSettings(await send());
    } catch (e) {
      setErrors(errorList(e));
    } finally {
      setBusy(false);
    }
  }
  function upload(file) {
    if (!file) return;
    if (file.size > LOGO_MB * 1024 * 1024) return setErrors([`The picture is larger than ${LOGO_MB} MB – choose a smaller one`]);
    const body = new FormData();
    body.append("logo", file);
    run(() => api.put("/api/branding/logo", body));
  }

  return (
    <div className="logo-field">
      <span className="label">Logo (optional)</span>
      <div className="row">
        <div className="logo-box">{logo ? <img src={logo} alt="Logo of the college" /> : <span className="muted">No logo</span>}</div>
        <div>
          <div className="row">
            <button type="button" disabled={busy} onClick={() => input.current.click()}>{busy ? "Saving…" : logo ? "Change logo" : "Choose a logo"}</button>
            {logo && <button type="button" className="link danger" disabled={busy} onClick={() => run(() => api.del("/api/branding/logo"))}>Remove</button>}
          </div>
          <p className="hint">PNG or JPG, up to {LOGO_MB} MB. Shown in the portal and on the bench slips, door notices and corridor posters.</p>
        </div>
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg" hidden aria-label="Logo of the college"
        onChange={(e) => { upload(e.target.files[0]); e.target.value = ""; }} />
      <Errors title="The logo was not saved" errors={errors} />
    </div>
  );
}
