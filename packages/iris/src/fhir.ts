/// <reference types="fhir" />
// Typed FHIR R4 REST client for the IRIS FHIR server. Types come from @types/fhir (namespace fhir4).
import { env } from "@hjb/env";
import { irisFetch } from "./http";

export type Resource = fhir4.FhirResource;
export type ResourceType = Resource["resourceType"];
export type ResourceOf<T extends ResourceType> = Extract<Resource, { resourceType: T }>;
export type SearchParams = Record<string, string | number | Array<string | number>>;

const FHIR_JSON = "application/fhir+json";
const base = env.IRIS_FHIR_PATH.replace(/\/$/, "");

function query(params: SearchParams = {}): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : [value]) qs.append(key, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

function entries<T extends ResourceType>(bundle: fhir4.Bundle): ResourceOf<T>[] {
  return (bundle.entry ?? []).flatMap((e) => (e.resource ? [e.resource as ResourceOf<T>] : []));
}

export const fhir = {
  read<T extends ResourceType>(type: T, id: string) {
    return irisFetch<ResourceOf<T>>(`${base}/${type}/${id}`, { accept: FHIR_JSON });
  },

  /** One page of search results as a plain array. Use `_count` to change the page size. */
  async search<T extends ResourceType>(type: T, params: SearchParams = {}) {
    const bundle = await irisFetch<fhir4.Bundle>(`${base}/${type}${query(params)}`, {
      accept: FHIR_JSON,
    });
    return { resources: entries<T>(bundle), total: bundle.total, bundle };
  },

  create<T extends ResourceType>(resource: ResourceOf<T> & { resourceType: T }) {
    return irisFetch<ResourceOf<T>>(`${base}/${resource.resourceType}`, {
      method: "POST",
      accept: FHIR_JSON,
      json: resource,
    });
  },

  update<T extends ResourceType>(resource: ResourceOf<T> & { resourceType: T; id: string }) {
    return irisFetch<ResourceOf<T>>(`${base}/${resource.resourceType}/${resource.id}`, {
      method: "PUT",
      accept: FHIR_JSON,
      json: resource,
    });
  },

  /** Everything known about one patient (Patient/$everything), flattened. */
  async everything(patientId: string, params: SearchParams = {}) {
    const bundle = await irisFetch<fhir4.Bundle>(
      `${base}/Patient/${patientId}/$everything${query(params)}`,
      { accept: FHIR_JSON },
    );
    return entries<ResourceType>(bundle);
  },

  /** POST a transaction/batch Bundle (e.g. Synthea patient files). */
  transaction(bundle: fhir4.Bundle) {
    return irisFetch<fhir4.Bundle>(base, { method: "POST", accept: FHIR_JSON, json: bundle });
  },

  capabilities() {
    return irisFetch<fhir4.CapabilityStatement>(`${base}/metadata`, { accept: FHIR_JSON });
  },
};

/** "Jane Doe" from a FHIR Patient/Practitioner name array. */
export function displayName(names: fhir4.HumanName[] | undefined): string {
  const n = names?.find((x) => x.use === "official") ?? names?.[0];
  if (!n) return "Unknown";
  const raw = n.text ?? [...(n.given ?? []), n.family].filter(Boolean).join(" ");
  // Synthea appends digits to names ("Alisia5 Ziemann98").
  return raw.replace(/\d+/g, "").trim();
}
