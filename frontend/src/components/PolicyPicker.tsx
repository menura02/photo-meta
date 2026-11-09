import { copy, type Language } from "../lib/i18n";
import { expansion } from "../lib/expansion-copy";
import type { Policy } from "../lib/types";
import { policies, policyLabel, profileCopy } from "../lib/profiles";

export function PolicyPicker({ language, policy, setPolicy, disabled, locationAllowed }: {
  language: Language;
  policy: Policy;
  setPolicy: (value: Policy) => void;
  disabled: boolean;
  locationAllowed: boolean;
}) {
  const t = expansion[language];
  return <fieldset className="policy-picker" disabled={disabled}>
    <legend>{t.policy}</legend>
    {policies.map(value => <label key={value}><input type="radio" name="policy" checked={policy === value}
      disabled={value === "location" && !locationAllowed} onChange={() => setPolicy(value)} />{policyLabel(value, language)}</label>)}
    <p>{policy === "all" ? copy[language].policy : policy === "location"
      ? t.locationDescription : profileCopy[language][`${policy}Description`]}</p>
    {!locationAllowed && <p>{t.locationUnsupported}</p>}
  </fieldset>;
}
