import { normalizeModel } from "./product-lookup";
import { officialManualUrl } from "./manual-evidence";

// No account token, cookies, referring page or user-supplied URL as the destination.
function post(path: "/api/product-lookup" | "/api/manual-suggestions", payload: object) {
  return fetch(path, {
    method: "POST", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    cache: "no-store", headers: {"Content-Type":"application/json","Cache-Control":"no-store"},
    body: JSON.stringify(payload)
  });
}

export function validLookupModel(input: string) {
  const model = normalizeModel(input);
  return model.length <= 80 && /^[A-Z0-9][A-Z0-9-]+(?:\([A-Z0-9]\))?$/.test(model);
}

export function lookupRequest(input: string) {
  const model = normalizeModel(input);
  if (!validLookupModel(model)) throw new Error("Invalid model");
  return post("/api/product-lookup", {model});
}

export function manualRequest(input: string, rawURL: string, consent: boolean) {
  const model = normalizeModel(input);
  if (!consent || !/^[A-Z0-9][A-Z0-9-]{1,79}$/.test(model)) throw new Error("Invalid manual request");
  return post("/api/manual-suggestions", {model, url:officialManualUrl(rawURL), manualConsentConfirmed:true});
}
