/**
 * A field-by-field merge for „Načíst znovu“ and „Přesto uložit“: what the person changed in the form since it was
 * opened (`typed` ≠ `base`) stays as typed, everything they did not touch follows the record as it is now (`fresh`).
 */
export function mergeTouched<F extends object>(base: F, typed: F, fresh: F): F {
  const out = { ...fresh }
  for (const key of Object.keys(base) as (keyof F)[]) if (typed[key] !== base[key]) out[key] = typed[key]
  return out
}
