// Clinical data from the IRIS FHIR server, shaped for the UI and for the AI.
import { displayName, fhir } from "@hjb/iris";

export interface PatientListItem {
  id: string;
  name: string;
  gender?: string;
  birthDate?: string;
}

export async function listPatients(opts: { name?: string; limit?: number } = {}) {
  const { resources, total } = await fhir.search("Patient", {
    _count: opts.limit ?? 50,
    ...(opts.name ? { name: opts.name } : {}),
  });
  const patients: PatientListItem[] = resources.map((p) => ({
    id: p.id!,
    name: displayName(p.name),
    gender: p.gender,
    birthDate: p.birthDate,
  }));
  return { patients, total };
}

/** Compact, LLM-friendly overview of one patient (conditions, meds, recent observations). */
export async function patientSummary(id: string) {
  const resources = await fhir.everything(id, { _count: 500 });
  const patient = resources.find((r) => r.resourceType === "Patient") as fhir4.Patient | undefined;
  const of = <T extends fhir4.FhirResource["resourceType"]>(type: T) =>
    resources.filter((r) => r.resourceType === type) as Extract<
      fhir4.FhirResource,
      { resourceType: T }
    >[];

  const conditions = of("Condition").map((c) => ({
    name: c.code?.text ?? c.code?.coding?.[0]?.display,
    onset: c.onsetDateTime,
    active: c.clinicalStatus?.coding?.[0]?.code === "active",
  }));
  const medications = of("MedicationRequest").map((m) => ({
    name: m.medicationCodeableConcept?.text ?? m.medicationCodeableConcept?.coding?.[0]?.display,
    status: m.status,
    authoredOn: m.authoredOn,
  }));
  const observations = of("Observation")
    .sort((a, b) => (b.effectiveDateTime ?? "").localeCompare(a.effectiveDateTime ?? ""))
    .slice(0, 40)
    .map((o) => ({
      name: o.code?.text ?? o.code?.coding?.[0]?.display,
      value: o.valueQuantity
        ? `${o.valueQuantity.value} ${o.valueQuantity.unit ?? ""}`.trim()
        : (o.valueCodeableConcept?.text ?? o.valueString),
      date: o.effectiveDateTime,
    }));

  return {
    id,
    name: displayName(patient?.name),
    gender: patient?.gender,
    birthDate: patient?.birthDate,
    conditions,
    medications,
    observations,
    resourceCounts: Object.fromEntries(
      Object.entries(
        resources.reduce<Record<string, number>>((acc, r) => {
          acc[r.resourceType] = (acc[r.resourceType] ?? 0) + 1;
          return acc;
        }, {}),
      ),
    ),
  };
}
