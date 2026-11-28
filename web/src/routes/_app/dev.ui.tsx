import { createFileRoute, Navigate } from '@tanstack/react-router'
import { Plus, RefreshCw, Save, Search, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Schemas } from '../../app/api'
import { SeriesToolbar } from '../../components/series/SeriesToolbar'
import { ViewSwitch } from '../../components/series/ViewSwitch'
import { Avatar } from '../../components/ui/Avatar'
import { Button, IconButton, buttonClass } from '../../components/ui/Button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from '../../components/ui/Dialog'
import { DateField, Field, FieldDescription, FieldError, FieldLabel, TextArea, TextInput } from '../../components/ui/Field'
import { FilterChips } from '../../components/ui/FilterChips'
import { KpiTile } from '../../components/ui/KpiTile'
import { Pill, type PillTone } from '../../components/ui/Pill'
import { SearchField } from '../../components/ui/SearchField'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { Select } from '../../components/ui/Select'
import { StepStrip } from '../../components/ui/StepStrip'
import { toast } from '../../components/ui/toast'
import { InfoHint } from '../../components/ui/InfoHint'
import { Tooltip, TruncatedText } from '../../components/ui/Tooltip'

// The kit showcase is for development only; a production build sends /dev/ui to the home page.
export const Route = createFileRoute('/_app/dev/ui')({ component: import.meta.env.DEV ? UiShowcase : () => <Navigate to="/" replace /> })

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Step = Schemas['StepSummaryDto']
const step = (shortCode: string, status: Step['status'], isLate = false): Step => ({
  step: 'Contouring',
  shortCode,
  status,
  isLate,
  dueDate: '2026-11-30',
  assigneeUserId: null,
  assigneeName: 'Jana Nováková',
})

const PILL_TONES: PillTone[] = ['neutral', 'info', 'ok', 'outline', 'warn', 'caution', 'data', 'brand']

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-surface p-5">
      <h2 className="mb-4 text-label font-semibold text-muted uppercase">{title}</h2>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  )
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>
}

function UiShowcase() {
  const [search, setSearch] = useState('')
  const [machine, setMachine] = useState<string | null>(null)
  const [density, setDensity] = useState<'compact' | 'comfortable'>('comfortable')
  const [chip, setChip] = useState('all')
  const [kpi, setKpi] = useState<string | null>('late')

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-6">
      <header>
        <h1 className="text-h1 font-semibold">UI kit</h1>
        <p className="text-body text-muted">Sdílené ovládací prvky (UI SDK). Jen pro vývoj, není v menu.</p>
      </header>

      <Section title="Button">
        {(['primary', 'secondary', 'ghost'] as const).map((variant) => (
          <Row key={variant}>
            <Button variant={variant}>Uložit</Button>
            <Button variant={variant} icon={Plus}>
              Nový pacient
            </Button>
            <Button variant={variant} size="sm" icon={Save}>
              Malé
            </Button>
            <Button variant={variant} disabled>
              Nedostupné
            </Button>
            <Button variant={variant} icon={Save} pendingAnnouncement="Ukládám" onClick={() => wait(1500)}>
              Čeká 1,5 s
            </Button>
          </Row>
        ))}
        <Row>
          <IconButton aria-label="Smazat" icon={Trash2} />
          <IconButton aria-label="Hledat" icon={Search} variant="secondary" />
          <IconButton aria-label="Přidat" icon={Plus} variant="primary" size="sm" />
          <IconButton aria-label="Smazat (nedostupné)" icon={Trash2} variant="secondary" disabled />
        </Row>
      </Section>

      <Section title="SearchField · Select · SegmentedControl">
        <Row>
          <SearchField label="Hledat v ukázce" placeholder="Hledat RČ nebo jméno…" value={search} onValueChange={setSearch} className="w-64" />
          <span className="text-small text-muted">Hodnota: „{search}“</span>
        </Row>
        <Row>
          <Select
            label="Přístroj (ukázka)"
            placeholder="Přístroj: všechny"
            options={[
              { value: '1', label: 'TrueBeam 1' },
              { value: '2', label: 'TrueBeam 2' },
              { value: '3', label: 'Halcyon', disabled: true },
            ]}
            value={machine}
            onValueChange={setMachine}
            className="min-w-48"
          />
          <Select label="Nedostupný výběr" placeholder="Nedostupné" options={[]} disabled className="min-w-40" />
        </Row>
        <Row>
          <SegmentedControl
            label="Hustota"
            options={[
              { value: 'compact', label: 'Kompaktní' },
              { value: 'comfortable', label: 'Pohodlná' },
            ]}
            value={density}
            onValueChange={setDensity}
          />
          <ViewSwitch />
          <span className="text-small text-muted">(přepínač zobrazení opravdu naviguje)</span>
        </Row>
      </Section>

      <Section title="FilterChips">
        <FilterChips
          label="Ukázkový filtr"
          options={[
            { value: 'all', label: 'Vše', count: 128 },
            { value: 'mine', label: 'Moje', count: 12 },
            { value: 'late', label: 'Nezakresleno včas', count: 4 },
            { value: 'archive', label: 'Archiv', count: 311 },
          ]}
          value={chip}
          onValueChange={setChip}
        />
      </Section>

      <MotionSection />

      <Section title="KpiTile">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <KpiTile
            tone="brand"
            title="Začíná do 3 dnů"
            value={7}
            hint="série s blížícím se startem"
            pressed={kpi === 'soon'}
            onPressedChange={(p) => setKpi(p ? 'soon' : null)}
          />
          <KpiTile
            tone="warn"
            title="Nezakresleno včas"
            value={4}
            hint="konturace po termínu"
            pressed={kpi === 'late'}
            onPressedChange={(p) => setKpi(p ? 'late' : null)}
          />
          <KpiTile title="K plánování" value={15} pressed={kpi === 'plan'} onPressedChange={(p) => setKpi(p ? 'plan' : null)} />
        </div>
      </Section>

      <Section title="Toast · Dialog">
        <Row>
          <Button variant="secondary" onClick={() => toast({ title: 'Série uložena' })}>
            Toast neutral
          </Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Krok dokončen', description: 'Konturace → Plánování', tone: 'ok' })}>
            Toast ok
          </Button>
          <Button
            variant="secondary"
            onClick={() => toast({ title: 'Nepodařilo se odeslat do ARIA', description: 'Zkusíme to znovu za minutu.', tone: 'warn' })}
          >
            Toast warn
          </Button>
          <Dialog>
            <DialogTrigger className={buttonClass()}>Otevřít dialog</DialogTrigger>
            <DialogContent>
              <DialogTitle>Dokončit „Konturace“</DialogTitle>
              <DialogDescription>Krok se označí jako hotový a série přejde do plánování.</DialogDescription>
              <div className="mt-5 flex flex-col gap-4">
                <Field>
                  <FieldLabel>Poznámka</FieldLabel>
                  <TextArea placeholder="Volitelné" />
                </Field>
              </div>
              <DialogFooter>
                <DialogClose className={buttonClass({ variant: 'secondary' })}>Zrušit</DialogClose>
                <DialogClose className={buttonClass()} value="confirm">
                  Potvrdit
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Row>
      </Section>

      <Section title="Field">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Příjmení</FieldLabel>
            <TextInput placeholder="Novák" required />
            <FieldDescription>Jak je v kartě pacienta.</FieldDescription>
          </Field>
          <Field invalid>
            <FieldLabel>Rodné číslo</FieldLabel>
            <TextInput defaultValue="123456/789" />
            <FieldError>Rodné číslo není platné.</FieldError>
          </Field>
          <Field>
            <FieldLabel>Datum CT simulace</FieldLabel>
            <DateField defaultValue="2026-11-28" />
          </Field>
          <Field>
            <FieldLabel>Přístroj</FieldLabel>
            <Select
              placeholder="Vyberte přístroj"
              options={[
                { value: '1', label: 'TrueBeam 1' },
                { value: '2', label: 'TrueBeam 2' },
              ]}
              size="md"
            />
          </Field>
          <Field disabled>
            <FieldLabel>Číslo série</FieldLabel>
            <TextInput defaultValue="2026/0412" />
          </Field>
          <Field>
            <FieldLabel>Poznámka</FieldLabel>
            <TextArea placeholder="Volitelné" />
          </Field>
        </div>
      </Section>

      <Section title="Pill · StepStrip · Avatar">
        <Row>
          {PILL_TONES.map((t) => (
            <Pill key={t} tone={t}>
              {t}
            </Pill>
          ))}
        </Row>
        <Row>
          <StepStrip steps={[step('S', 'Done'), step('K', 'Open'), step('P', 'Pending'), step('O', 'Pending'), step('V', 'NotApplicable')]} />
          <StepStrip steps={[step('S', 'Done'), step('K', 'Open', true), step('P', 'Pending'), step('O', 'Pending'), step('V', 'Pending')]} />
          <StepStrip
            size="sm"
            steps={[step('S', 'Done'), step('K', 'Done'), step('P', 'Done'), step('O', 'Open'), step('V', 'Pending')]}
          />
        </Row>
        <Row>
          <Avatar name="Jana Nováková" />
          <Avatar name="MUDr. Petr Svoboda" size="md" />
          <Avatar name={null} />
        </Row>
      </Section>

      <Section title="Tooltip · InfoHint">
        <Row>
          <Tooltip interactive className={buttonClass({ variant: 'secondary', size: 'sm' })} content="Uloží změny série">
            Uložit
          </Tooltip>
          <Tooltip interactive aria-label="Obnovit" className={buttonClass({ variant: 'ghost', size: 'sm' })} content="Obnovit seznam">
            <RefreshCw aria-hidden size={16} />
          </Tooltip>
          <Pill tone="warn" hint="Termín kroku už minul a krok není hotový.">
            Po termínu
          </Pill>
          <Pill tone="caution" hint="Datum zakreslení je zadané, ale plánování nemá přiřazeného fyzika.">
            Chybí plánující
          </Pill>
          <span className="w-40">
            <TruncatedText text="Prostata · VMAT · TrueBeam 2 (LU3), kurz C1.2" className="text-caption text-ink-2" />
          </span>
        </Row>
        <Row>
          <span className="inline-flex items-center gap-1.5 text-small font-medium text-ink-2">
            Zakreslení
            <InfoHint label="Zakreslení">Datum, do kdy má lékař hotovou konturaci. Je to termín kroku K.</InfoHint>
          </span>
          <span className="inline-flex items-center gap-1.5 text-small font-medium text-ink-2">
            OVS
            <InfoHint label="OVS" side="bottom">
              Datum zadání do R&amp;V: poslední pracovní den před zahájením. Počítá se samo.
            </InfoHint>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-small font-medium text-on-strong">
            Na oranžové
            <InfoHint label="Na oranžové" tone="onStrong">
              Varianta pro tmavé a oranžové plochy.
            </InfoHint>
          </span>
        </Row>
        <p className="m-0 text-caption text-muted">
          První tooltip čeká 500 ms, další při přejíždění naskočí hned. InfoHint se otevře i klepnutím (dotykové obrazovky).
        </p>
      </Section>

      <Section title="SeriesToolbar (URL f / m / q)">
        <SeriesToolbar counts={{ All: 128, Mine: 12, ContouringOverdue: 4 }}>
          <Button size="sm" icon={Plus}>
            Nová série
          </Button>
        </SeriesToolbar>
      </Section>

    </div>
  )
}

const LONG_FILTERS = [
  { value: 'all', label: 'Vše' },
  { value: 'mine', label: 'Moje' },
  { value: 'soon', label: 'Méně než 3 dny' },
  { value: 'plan', label: 'K plánování' },
  { value: 'incomplete', label: 'Neúplné záznamy' },
  { value: 'late', label: 'Nezakresleno včas' },
  { value: 'archive', label: 'Archiv' },
] as const

type LongFilter = (typeof LONG_FILTERS)[number]['value']

const randomCounts = () =>
  Object.fromEntries(LONG_FILTERS.map((f) => [f.value, Math.floor(Math.random() * (f.value === 'all' ? 200 : 40))])) as Record<
    LongFilter,
    number
  >

/** Motion in the kit: sliding active pill, rolling counts, edge-faded scroll, controls that keep their size. */
function MotionSection() {
  const [filter, setFilter] = useState<LongFilter>('all')
  const [counts, setCounts] = useState<Record<LongFilter, number> | null>(() => randomCounts())
  const [view, setView] = useState<'table' | 'kanban'>('table')
  const [kpi, setKpi] = useState(false)
  const [machine, setMachine] = useState<string | null>('1')

  return (
    <Section title="Motion">
      <p className="m-0 text-small text-muted">
        Černý štítek se přesouvá mezi filtry, počty se při změně přetočí. Šířka prvků se při přepnutí nemění. Se
        sníženým pohybem (prefers-reduced-motion) se vše přepne hned.
      </p>
      <Row>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => setCounts(randomCounts())}>
          Změnit počty
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCounts(null)}>
          Počty se načítají
        </Button>
      </Row>
      <FilterChips
        label="Filtr v ukázce pohybu"
        options={LONG_FILTERS.map((f) => ({ ...f, count: counts?.[f.value] }))}
        showCounts
        value={filter}
        onValueChange={setFilter}
      />
      <div className="max-w-sm rounded-md border border-dashed border-line-strong p-3">
        <p className="mt-0 mb-2 text-caption text-muted">Úzký řádek: posouvá se do strany, okraje se ztrácejí, vybraný filtr je vždy vidět.</p>
        <FilterChips
          label="Filtr v úzkém řádku"
          options={LONG_FILTERS.map((f) => ({ ...f, count: counts?.[f.value] }))}
          showCounts
          value={filter}
          onValueChange={setFilter}
        />
      </div>
      <Row>
        <SegmentedControl
          label="Zobrazení v ukázce"
          options={[
            { value: 'table', label: 'Tabulka' },
            { value: 'kanban', label: 'Kanban' },
          ]}
          value={view}
          onValueChange={setView}
        />
        <Select
          label="Přístroj v ukázce pohybu"
          options={[
            { value: '1', label: 'Halcyon' },
            { value: '2', label: 'TrueBeam 2 (bunkr B)' },
            { value: '3', label: 'Ethos' },
          ]}
          value={machine}
          onValueChange={setMachine}
        />
        <Button onClick={() => wait(1500)} pendingAnnouncement="Ukládám">
          Uložit bez ikony
        </Button>
      </Row>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile
          tone="warn"
          title="Nezakresleno včas"
          value={counts?.late ?? 0}
          hint="počet se přetočí po „Změnit počty“"
          pressed={kpi}
          onPressedChange={setKpi}
        />
      </div>
    </Section>
  )
}
