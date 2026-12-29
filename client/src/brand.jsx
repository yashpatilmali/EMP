// The college's settings, read once for the whole portal: the sidebar, the setup wizard and the
// printed slips, notices and posters show its name and logo.

import { createContext, useContext, useEffect, useState } from "react";
import { api, errorList } from "./api.js";

const BrandContext = createContext(null);

/** { settings, setSettings, logo, errors, reload }: `settings` is null until read, `logo` when none was uploaded. */
export const useBrand = () => useContext(BrandContext);

export function BrandProvider({ children }) {
  const [settings, setSettings] = useState(null);
  const [errors, setErrors] = useState([]);
  function reload() {
    setErrors([]);
    api.get("/api/settings").then(setSettings).catch((e) => setErrors(errorList(e)));
  }
  useEffect(reload, []);
  // The address changes with every upload, so a new logo is shown at once.
  const logo = settings?.logoAt ? `/api/branding/logo?v=${Date.parse(settings.logoAt)}` : null;
  return <BrandContext.Provider value={{ settings, setSettings, logo, errors, reload }}>{children}</BrandContext.Provider>;
}
