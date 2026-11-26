import { env } from "@hjb/env";
import { irisFetch } from "./http";

export type { ResourceOf, ResourceType, SearchParams } from "./fhir";
export { displayName, fhir } from "./fhir";
export { IrisError, irisFetch } from "./http";
export { sql, sqlTyped } from "./sql";
export { type VectorDoc, vectorStore } from "./vector";

/** True when the IRIS web server answers. Use it to hide IRIS features when IRIS is not running. */
export async function irisAvailable(): Promise<boolean> {
  try {
    await irisFetch(`${env.IRIS_FHIR_PATH}/metadata`, {
      accept: "application/fhir+json",
      signal: AbortSignal.timeout(2_000),
    });
    return true;
  } catch {
    return false;
  }
}
