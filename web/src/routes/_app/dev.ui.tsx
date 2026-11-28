import { createFileRoute } from '@tanstack/react-router'
import { Plus, Save, Search, Trash2 } from 'lucide-react'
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
import { Toaster, toast } from '../../components/ui/toast'

export const Route = createFileRoute('/_app/dev/ui')({ component: UiShowcase })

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
          <ViewSwitch current="overview" />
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
            { value: 'archive', label: 'Archiv' },
          ]}
          value={chip}
          onValueChange={setChip}
        />
      </Section>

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

      <Section title="SeriesToolbar (URL f / m / q)">
        <SeriesToolbar counts={{ All: 128, Mine: 12, ContouringOverdue: 4 }}>
          <Button size="sm" icon={Plus}>
            Nová série
          </Button>
        </SeriesToolbar>
      </Section>

      <Toaster />
    </div>
  )
}
