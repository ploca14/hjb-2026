# FHIR R4 facade

RT-CareFlow keeps its relational domain model. The read-only facade at `/fhir/r4` translates existing rows at the
HTTP boundary and emits `application/fhir+json`; it does not persist FHIR resources.

| FHIR resource | RT-CareFlow source | Mapping |
| --- | --- | --- |
| `Patient` | `Patient` | Internal patient id → FHIR id; birth number → official identifier; first/last name → `name`. |
| `EpisodeOfCare` | `Series` | Series id → FHIR id; `C{number}` → identifier; patient reference; archived → `finished`, deleted → `entered-in-error`, otherwise `active`; start date → period start. CT, contouring, and R&V dates are extensions. |
| `Task` | `WorkflowStepState` + `WorkflowStepDefinition` | Step-state id → FHIR id; statuses map Pending/Open/Done/NotApplicable → requested/in-progress/completed/cancelled; step label → code text; patient and episode references; due date → restriction period end; assignee name → owner display. |

Deleted patients are never returned; for series, `status=active` and `status=finished` exclude deleted ones and `status=entered-in-error` lists them.

`GET /fhir/r4/metadata` is the capability statement and is anonymous (as FHIR clients expect). Resource read and search endpoints require the existing
`series.read` permission, i.e. a logged-in user (cookie, the same login as the app); there is no API-key access for other hospital systems yet. Supported searches are `Patient?identifier=`, `Patient?name=`,
`EpisodeOfCare?patient=&status=`, and `Task?patient=&status=`; `_count` is capped at 200. Search returns
FHIR `Bundle` searchsets with `self` and `next` links (the next link carries an offset); missing reads return
`OperationOutcome`.

This is an initial read/search surface, not a complete national or MOÚ implementation guide. It does not currently
provide writes, history, Practitioner resources, course resources, diagnoses, or formal custom
StructureDefinitions for the series date extensions. The birth-number identifier system and extension canonical
URLs are RT-CareFlow-owned placeholders and should be assigned/registered for deployment.
