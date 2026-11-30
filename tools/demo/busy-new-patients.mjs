#!/usr/bin/env node
// Demo data: the pack's PatientActivity.csv plus a few made-up new patients, so the load forecast shows days with
// more new patients than a machine handles (the soft cap, default 5 per machine and day).
//
//   node tools/demo/busy-new-patients.mjs            → data/demo/PatientActivity.csv (+ ActivityNameENU.csv)
//
// Then point the app at it:
//   docker compose: PATIENT_ACTIVITY_CSV=/data/demo/PatientActivity.csv in .env, then `docker compose -f docker-compose.yml up -d app`
//   dotnet run:     Dashboard__PatientActivityPath=data/demo/PatientActivity.csv
//
// The pack stays untouched. Added patients are synthetic: ids from 990001, first name "DEMO", no real person. Each one
// gets "1_New Start" on its day, then "2_Daily Treatment" every working day to the export's last day, all "Open".

import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const packDir = join(root, '07-rt-careflow', '6. pacienti LU')
const outDir = join(root, 'data', 'demo')

/** New patients ("1_New Start") per machine and day after this script; the export's own ones count too. */
const TARGETS = [
  { machine: 'TrueBeam_LU3', day: '2026-11-30', newPatients: 7 }, // over the cap
  { machine: 'TrueBeam_LU2', day: '2026-12-01', newPatients: 5 }, // exactly the cap: no warning
  { machine: 'TrueBeam_LU1', day: '2026-12-02', newPatients: 6 }, // over the cap
  { machine: 'TrueBeam_LU5', day: '2026-12-03', newPatients: 8 }, // well over the cap
]
const NEW_START = '1_New Start'
const DAILY = '2_Daily Treatment'

const text = readFileSync(join(packDir, 'PatientActivity.csv'), 'utf8').replace(/^﻿/, '')
const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
const header = lines[0].split(',')
const col = (name) => header.indexOf(name)
const [cAppt, cAct, cPat, cStatus, cMachine] = ['AppointmentDateTime', 'ActivityNameENU', 'DimPatientID', 'AppointmentStatus', 'MachineId'].map(col)

/** "11/30/2026 7:00:00 AM" → "2026-11-30" */
const isoOf = (s) => {
  const [m, d, y] = s.split(' ')[0].split('/').map(Number)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
/** "2026-11-30", 16, 12 → "11/30/2026 4:12:00 PM" */
const apptOf = (iso, hour, minute) => {
  const [y, m, d] = iso.split('-').map(Number)
  const h12 = ((hour + 11) % 12) + 1
  return `${m}/${d}/${y} ${h12}:${String(minute).padStart(2, '0')}:00 ${hour < 12 ? 'AM' : 'PM'}`
}
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isWorkingDay = (iso) => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay())

const rows = lines.slice(1).map((l) => l.split(','))
const lastDay = rows.map((r) => isoOf(r[cAppt])).sort().at(-1)

const existing = new Map()
for (const r of rows) {
  if (r[cAct] !== NEW_START || r[cStatus] === 'Cancelled') continue
  const key = `${r[cMachine]}|${isoOf(r[cAppt])}`
  if (!existing.has(key)) existing.set(key, new Set())
  existing.get(key).add(r[cPat])
}

let nextId = 990001
const added = []
const summary = []
for (const t of TARGETS) {
  const have = existing.get(`${t.machine}|${t.day}`)?.size ?? 0
  const add = Math.max(0, t.newPatients - have)
  for (let i = 0; i < add; i++) {
    const id = String(nextId++)
    // Late-afternoon slots, 12 minutes apart, so the made-up patients are easy to tell apart in the export.
    const minutes = 16 * 60 + i * 12
    const [hour, minute] = [Math.floor(minutes / 60), minutes % 60]
    for (let day = t.day; day <= lastDay; day = addDays(day, 1)) {
      if (!isWorkingDay(day)) continue
      const activity = day === t.day ? NEW_START : DAILY
      const row = Array(header.length).fill('')
      row[cAppt] = apptOf(day, hour, minute)
      row[cAct] = activity
      row[cPat] = id
      row[col('PatientFirstName')] = 'DEMO'
      row[cStatus] = 'Open'
      row[col('AppointmentStatus1')] = 'Open'
      row[cMachine] = t.machine
      added.push(row.join(','))
    }
  }
  summary.push(`${t.machine.replace(/^.*_/, '')} ${t.day}: ${have} in the export + ${add} demo = ${have + add} new patients`)
}

mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, 'PatientActivity.csv'), '﻿' + [lines[0], ...rows.map((r) => r.join(',')), ...added].join('\r\n') + '\r\n')
copyFileSync(join(packDir, 'ActivityNameENU.csv'), join(outDir, 'ActivityNameENU.csv'))

console.log(`Wrote ${join(outDir, 'PatientActivity.csv')}: ${rows.length} pack rows + ${added.length} demo rows (${nextId - 990001} patients)`)
for (const s of summary) console.log(`  ${s}`)
