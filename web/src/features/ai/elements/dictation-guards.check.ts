// Checks of the dictation clean-up guards; the web project has no test runner, so: node src/features/ai/elements/dictation-guards.check.ts
import { acceptCleanup, addedPatientName, keepSpokenForms } from './dictation-guards.ts'

const patients = ['Nagy Ferenc', 'Novák Jan', 'Dvořáková Marie', 'Tuvshin Dana']
const page = 'Otevřená série 2025/0042-1, pacient Nagy Ferenc; Kroky: Konturace: hotovo, D-anonym David'
let failed = 0
function check(name: string, ok: boolean) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`)
  if (!ok) failed++
}

// A misheard name corrected to the patient on the page passes.
check('Nagy from "nadži", on the page', acceptCleanup('Nagy má hotovou konturaci.', 'nadži má hotovou konturaci', page, patients))
check('declined "u Nagye" from "u nagije"', acceptCleanup('Posuň zahájení u Nagye na pátek.', 'posuň zahájení u nagije na pátek', page, patients))
// Not on the page, but it sounds like what was said.
check('Nováka heard as "nováka", off the page', addedPatientName('Otevři Nováka.', 'otevři nováka', page, patients) === null)
check('Dvořáková heard as "dvořákova"', addedPatientName('Dvořáková má konturaci.', 'dvořákova má konturaci', page, patients) === null)
// A patient nobody said and the page doesn't show is the model adding.
check('Novák put in from nothing', addedPatientName('Dej to Novákovi.', 'dej to petrovi', page, patients) === 'novak')
check('Dvořáková swapped for "Horák"', !acceptCleanup('Otevři Dvořákovou.', 'otevři horáka', page, patients))
// The guards that were there before.
check('much longer output', !acceptCleanup('Nagy má hotovou konturaci a zítra se bude plánovat celý kurz na LU2.', 'nagy má konturaci', page, patients))
check('staff name nobody said', !acceptCleanup('Dej to D-anonym Petrovi.', 'dej to petrovi', page, patients))
check('plain clean-up', acceptCleanup('Dej to Petrovi.', 'dej to Davidovi, ne, Petrovi', page, patients))
check('empty output', !acceptCleanup('', 'něco', page, patients))
// A spoken step name keeps the ending it was said with; other words and fixed names are left alone.
const steps = ['CT simulace', 'Stažení dat', 'Konturace', 'Plánování', 'Ověření (QA)', 'Zahájení']
check('konturace back to the spoken konturaci', keepSpokenForms('Nagy má hotovou konturace.', 'nadži má hotovou konturaci', steps) === 'Nagy má hotovou konturaci.')
check('capital kept', keepSpokenForms('Konturace je hotová.', 'konturaci je hotová', steps) === 'Konturaci je hotová.')
check('same form untouched', keepSpokenForms('Konturace je hotová.', 'konturace je hotová', steps) === 'Konturace je hotová.')
check('declined patient name untouched', keepSpokenForms('Posuň zahájení u Nagye.', 'posuň zahájení u nagije', steps) === 'Posuň zahájení u Nagye.')
check('step not said is not invented', keepSpokenForms('Plánování je hotové.', 'planovani je hotové', steps) === 'Plánování je hotové.')

if (failed) throw new Error(`${failed} dictation guard checks failed`)
