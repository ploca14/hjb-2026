import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'

// The demo path from docs/orchestration-prompt.md § 6. Every run uses a new birth number, so it also passes on a
// database that already has earlier runs; `run-fresh.sh` runs it twice from an empty database.
// Point it at another stack with APP_URL, ARIA_URL and MAILPIT_URL.
const ARIA = process.env.ARIA_URL ?? 'http://localhost:8090'
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025'
const API_KEY = process.env.INTAKE_API_KEY ?? 'demo-ct-key'
const ldapEnabled = process.env.E2E_LDAP === '1'
const directoryPassword = 'Directory123!'
const localPassword = 'Demo123!'
const physician = ldapEnabled ? 'dr-ldap' : 'lekar'
const physicist = ldapEnabled ? 'ph-ldap' : 'fyzik'
const clinicalPassword = ldapEnabled ? directoryPassword : localPassword

const birthNumber = '9' + String(Date.now()).slice(-9)
const lastName = 'Demotestová'
// How tables show it: „989610/5935“.
const shownBirthNumber = `${birthNumber.slice(0, 6)}/${birthNumber.slice(6)}`

async function login(page: Page, user: string, password: string) {
  await page.goto('/login')
  await page.locator('#userName').fill(user)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Přihlásit se' }).click()
  await expect(page.getByText('Odhlásit se')).toBeVisible()
}

async function logout(page: Page) {
  await page.getByText('Odhlásit se').click()
  await expect(page).toHaveURL(/\/login/)
}

async function me(request: APIRequestContext) {
  const r = await request.get('/api/auth/me')
  expect(r.ok()).toBeTruthy()
  return (await r.json()) as { id: number; displayName: string; roleName: string }
}

async function integrationLog(request: APIRequestContext, seriesId: number) {
  const r = await request.get(`/api/series/${seriesId}/integration-log`)
  expect(r.ok()).toBeTruthy()
  return (await r.json()) as { channel: string; status: string; summary: string; attempts: number }[]
}

// „Teď na řadě“ card on the series detail: a region named after the open step, with its assignee and done button.
function nowCard(page: Page) {
  return page.getByRole('region').filter({ hasText: 'Teď na řadě' })
}

async function expectCurrentStep(page: Page, label: string) {
  await expect(nowCard(page).getByRole('heading', { level: 2 })).toHaveText(label)
}

function assignee(page: Page, label: string) {
  return nowCard(page).getByRole('button', { name: new RegExp(`^Řešitel kroku ${label}:`) })
}

// Assignee pickers are UI SDK comboboxes, not native selects: open the trigger, click the option.
async function pick(page: Page, trigger: Locator, option: string) {
  await trigger.click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(trigger).toContainText(option)
}

// The done button says the step in plain words („Data jsou stažená“); it opens the hand-over form.
async function complete(page: Page, label: string, doneButton: string, nextAssignee: string | null) {
  await nowCard(page).getByRole('button', { name: doneButton }).click()
  const form = page.locator('form', { hasText: `Dokončit „${label}“` })
  if (nextAssignee) await pick(page, form.getByRole('combobox'), nextAssignee)
  await form.getByRole('button', { name: 'Potvrdit' }).click()
  await expect(form).toBeHidden()
}

test('LDAP rejects invalid credentials and accounts without a mapped group', async ({ request }) => {
  test.skip(!ldapEnabled, 'Requires the LDAP Compose overlay')
  for (const [userName, password] of [[physician, localPassword], ['no-role-ldap', directoryPassword]]) {
    const response = await request.post('/api/auth/login', { data: { userName, password } })
    expect(response.status()).toBe(401)
    expect((await request.get('/api/auth/me')).status()).toBe(401)
  }
})

test('demo path: intake → hand-overs → ARIA + e-mail → fail mode → views → admin', async ({ page, request, browser }) => {
  // Resolve the physician's display name for the clinical hand-over.
  const lekarCtx = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const physicianLogin = await lekarCtx.request.post('/api/auth/login', { data: { userName: physician, password: clinicalPassword } })
  expect(physicianLogin.ok()).toBeTruthy()
  const lekar = await me(lekarCtx.request)
  await lekarCtx.close()
  expect(lekar.roleName).toBe('Physician')

  // 1. Physicist logs in; Přehled shows migrated series and the overdue KPI.
  await login(page, physicist, clinicalPassword)
  const fyzik = await me(page.request)
  expect(fyzik.roleName).toBe('MedicalPhysicist')
  await expect(page.getByRole('heading', { name: 'Přehled sérií' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^\d+ Nezakresleno včas$/ })).toBeVisible()
  await expect(page.getByText(/\b[1-9]\d+ aktivních sérií\b/).first()).toBeVisible()

  // 2. The CT system sends a simulation; it waits in Import; confirming creates the series.
  const intake = await request.post('/api/v1/ct-simulations', {
    headers: { 'X-Api-Key': API_KEY },
    data: { patientId: birthNumber, lastName, firstName: 'Eva', courseId: 'C1.1', ctSimDate: '2026-09-10' },
  })
  expect(intake.status()).toBe(202)
  const replay = await request.post('/api/v1/ct-simulations', {
    headers: { 'X-Api-Key': API_KEY },
    data: { patientId: birthNumber, lastName, firstName: 'Eva', courseId: 'C1.1', ctSimDate: '2026-09-10' },
  })
  expect((await replay.json()).replayed).toBe(true)

  await page.getByRole('link', { name: 'Import', exact: true }).click()
  const intakeRow = page.getByRole('row').filter({ hasText: shownBirthNumber })
  await expect(intakeRow).toContainText('Nový pacient + série')
  await intakeRow.getByRole('checkbox', { name: `Vybrat ${lastName}` }).check()
  await page.getByRole('button', { name: 'Potvrdit vybrané' }).click()
  await expect(page.getByText(/Hotovo: potvrzeno 1/)).toBeVisible()
  await page.getByRole('button', { name: 'Potvrzené', exact: true }).click()
  const open = page.getByRole('row').filter({ hasText: shownBirthNumber }).getByRole('link', { name: 'otevřít sérii →' })
  await expect(open).toBeVisible()
  await open.click()
  await expect(page).toHaveURL(/\/series\/\d+/)
  const seriesId = Number(page.url().match(/\/series\/(\d+)/)![1])
  await expectCurrentStep(page, 'Stažení dat')

  // 3. Assign Data download to yourself and complete it, handing Contouring to the physician.
  await pick(page, assignee(page, 'Stažení dat'), fyzik.displayName)
  const handoverAt = Date.now() - 5_000 // small allowance for clock skew between this machine and Mailpit
  await complete(page, 'Stažení dat', 'Data jsou stažená', lekar.displayName)
  await expectCurrentStep(page, 'Konturace')

  await expect
    .poll(async () => (await integrationLog(page.request, seriesId)).map((m) => `${m.channel}:${m.status}`).sort().join(','), {
      timeout: 30_000,
    })
    .toContain('AriaApi:Sent')
  const log = await integrationLog(page.request, seriesId)
  expect(log.some((m) => m.channel === 'AriaBatchFile' && m.status === 'Sent')).toBeTruthy()
  expect(log.some((m) => m.channel === 'Email' && m.status === 'Sent')).toBeTruthy()

  // The physician's hand-over e-mail for this series is in Mailpit (no birth number in it). Mailpit may be shared
  // with other stacks, so match this series' code, the physician as recipient and a time after the hand-over.
  const seriesCode = ((await (await page.request.get(`/api/series/${seriesId}`)).json()) as { code: string }).code
  const subject = `předání – Konturace, série ${seriesCode}`
  await expect
    .poll(async () => {
      const r = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`)
      const messages = ((await r.json()).messages ?? []) as { Subject: string; Created: string; To: { Name: string }[] }[]
      return messages.some(
        (m) => m.Subject.includes(subject) && Date.parse(m.Created) >= handoverAt && m.To.some((t) => t.Name === lekar.displayName),
      )
    }, { timeout: 30_000 })
    .toBe(true)

  // The fake ARIA console shows UpdateDoctorAssignedToPatientRequest for this patient.
  await expect
    .poll(async () => {
      const reqs = (await (await request.get(`${ARIA}/api/requests`)).json()) as { requestType: string; body: string; statusCode: number }[]
      return reqs.some((r) => r.requestType === 'UpdateDoctorAssignedToPatientRequest' && r.statusCode === 200 && r.body.includes(birthNumber))
    }, { timeout: 30_000 })
    .toBe(true)
  await page.goto(`${ARIA}/`)
  await expect(page.getByText(birthNumber).first()).toBeVisible()
  await page.goto(`/series/${seriesId}`)

  // 5. Fail mode on, reassign Contouring → outbox shows a failure, then succeeds after fail mode is off.
  await request.post(`${ARIA}/api/fail-mode?enabled=true`)
  try {
    const select = assignee(page, 'Konturace')
    await select.click()
    const options = page.getByRole('option')
    await expect.poll(() => options.count()).toBeGreaterThan(2)
    const names = (await options.allTextContents()).map((t) => t.trim())
    await page.keyboard.press('Escape')
    const other = names.find((n) => n !== lekar.displayName && !/nepřiřazeno|zrušeno/i.test(n))!
    await pick(page, select, other)
    await expect
      .poll(async () => (await integrationLog(page.request, seriesId)).some((m) => m.channel === 'AriaApi' && m.status === 'Failed'), {
        timeout: 30_000,
      })
      .toBe(true)
  } finally {
    await request.post(`${ARIA}/api/fail-mode?enabled=false`)
  }
  await expect
    .poll(async () => (await integrationLog(page.request, seriesId)).filter((m) => m.channel === 'AriaApi').every((m) => m.status === 'Sent'), {
      timeout: 60_000,
    })
    .toBe(true)
  await logout(page)

  // 4. The physician completes Contouring and assigns the planner.
  await login(page, physician, clinicalPassword)
  expect(await me(page.request)).toMatchObject({ id: lekar.id, roleName: 'Physician' })
  expect((await page.request.get('/api/roles')).status()).toBe(403)
  await page.goto(`/series/${seriesId}`)
  await complete(page, 'Konturace', 'Konturace je hotová', fyzik.displayName)
  await expectCurrentStep(page, 'Plánování')
  await expect(nowCard(page)).toContainText(fyzik.displayName)

  // 6. Klasická tabulka and Kanban show the new series in the right state.
  await page.goto('/classic')
  await page.getByLabel('Hledat').fill(birthNumber)
  await expect(page.getByText(lastName).first()).toBeVisible()
  await page.goto('/kanban')
  await page.getByLabel('Hledat').fill(birthNumber)
  const planningColumn = page.locator('section, div').filter({ has: page.getByText('Plánování', { exact: true }) }).filter({ hasText: lastName })
  await expect(planningColumn.first()).toBeVisible()
  await logout(page)

  // 7. Admin: migration report, data issues, and one new permission for a role.
  await login(page, 'admin', localPassword)
  await page.goto('/admin/data-issues')
  await expect(page.getByText('Migrace z Accessu')).toBeVisible()
  await expect(page.getByText('Serie → Series')).toBeVisible()
  await expect(page.getByText('Duplicitní číslo kurzu v sérii').first()).toBeVisible()

  await page.goto('/admin/roles')
  const perm = page.getByLabel('Lékař: Zobrazit odchozí zprávy (ARIA, e-mail)')
  const before = await perm.isChecked()
  const physicianHas = async () => {
    const roles = (await (await page.request.get('/api/roles')).json()) as { name: string; permissions: string[] }[]
    return roles.find((r) => r.name === 'Physician')!.permissions.includes('outbox.read')
  }
  const saveRole = async () => {
    await page.locator('button:enabled', { hasText: 'Uložit' }).click()
    await expect(page.getByText('neuloženo')).toBeHidden()
  }
  await perm.click()
  await saveRole()
  await expect.poll(physicianHas).toBe(!before)
  // Put it back so the next run starts from the same state.
  await perm.click()
  await saveRole()
  await expect.poll(physicianHas).toBe(before)
})
