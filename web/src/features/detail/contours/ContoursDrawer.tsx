import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from '@ui-sdk/react/drawer'
import { Popover, PopoverClose, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover'
import { Check, Clock, FlaskConical, RotateCcw, Undo2, X } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { Schemas } from '../../../app/api'
import { useMe } from '../../../app/auth'
import { stepState, type StepState } from '../../../components/detail/stepState'
import { Button, buttonClass } from '../../../components/ui/Button'
import { Field, FieldLabel, TextArea } from '../../../components/ui/Field'
import { toast } from '../../../components/ui/toast'
import { Tooltip } from '../../../components/ui/Tooltip'
import { cn } from '../../../lib/cn'
import { errorText } from '../../../ui/errors'
import { formatDate } from '../../../ui/format'
import { useCompleteStep, type SeriesDetail } from '../../series/queries'
import { completeRefusal } from '../../series/steps'
import { Badge, Missing, type BadgeTone } from '../Badge'
import { ContourViewer } from './ContourViewer'
import { contourSet, type Structure } from './fixture'
import { StructureTree } from './StructureTree'
import { useContoursParam } from './useContoursParam'

type Course = Schemas['CourseDto']

const stepLook: Record<StepState, [BadgeTone, string]> = {
  late: ['warn', 'Po termínu'],
  current: ['info', 'Čeká'],
  pending: ['info', 'Čeká'],
  done: ['ok', 'Schváleno'],
  na: ['none', 'Neuplatní se'],
}

const czCount = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`
const number = (n: number) => n.toLocaleString('cs-CZ')

/** Contours of one course (`?kontury=<courseId>`): structure tree, schematic viewer, detail and approval. */
export function ContoursDrawer({ s }: { s: SeriesDetail }) {
  const { courseId, close } = useContoursParam()
  const course = s.courses.find((c) => c.id === courseId) ?? null
  // The drawer keeps showing its course while it slides out.
  const last = useRef<Course | null>(null)
  if (course) last.current = course
  const shown = course ?? last.current

  return (
    <Drawer side="right" open={!!course} onOpenChange={(open) => !open && close()} physics={{ response: 0.2, dampingRatio: 1 }}>
      <DrawerBackdrop className="fixed inset-0 m-0 size-full max-h-none max-w-none border-0 bg-ink/20 p-0" />
      <DrawerContent className="flex h-full w-[min(1040px,100vw)] flex-col border-l border-line bg-surface shadow-pop outline-none">
        {shown && <ContoursBody key={shown.id} s={s} course={shown} onClose={close} />}
      </DrawerContent>
    </Drawer>
  )
}

function ContoursBody({ s, course, onClose }: { s: SeriesDetail; course: Course; onClose: () => void }) {
  const { data: me } = useMe()
  const complete = useCompleteStep()
  const step = s.steps.find((x) => x.step === 'Contouring')
  const doctor = step?.assigneeName ?? step?.completedByName ?? null
  const set = useMemo(
    () => contourSet(course, { doctor, baseDate: s.contouringDate ?? s.ctSimulationDate }),
    [course, doctor, s.contouringDate, s.ctSimulationDate],
  )
  const structures = set.structures
  const [selected, setSelected] = useState<string | null>(
    () => (structures.find((x) => x.kind === 'target' && x.d && !x.dashed) ?? structures.find((x) => x.d) ?? structures[0])?.id ?? null,
  )
  const [visible, setVisible] = useState(() => new Set(structures.filter((x) => !x.hiddenByDefault).map((x) => x.id)))
  const [hovered, setHovered] = useState<string | null>(null)
  const [returned, setReturned] = useState<string | null>(null)

  const state = step ? stepState(step) : null
  const done = step?.status === 'Done'
  const missing = structures.filter((x) => x.d === null)
  const missingTargets = missing.filter((x) => x.kind === 'target')
  const hidden = structures.filter((x) => x.d !== null && !visible.has(x.id))
  const current = structures.find((x) => x.id === selected) ?? null

  const refusal = !step
    ? 'Série nemá krok Konturace.'
    : done
      ? 'Kontury jsou už schválené.'
      : step.status !== 'Open'
        ? 'Konturace ještě není na řadě.'
        : (completeRefusal(me, step.responsibleRole, step.displayName) ??
          (missingTargets.length > 0
            ? `Chybí kontura cílového objemu: ${missingTargets.map((x) => x.name).join(', ')}.`
            : returned !== null
              ? 'Kontury jsou vrácené k úpravě.'
              : null))

  const approve = () =>
    complete.mutateAsync({ stepId: step!.id, nextAssigneeUserId: null }).then(
      () => {
        toast({ title: 'Kontury schváleny', description: `Konturace série ${s.code} je hotová · kurz ${course.code}`, tone: 'ok' })
        onClose()
      },
      (e) => toast({ title: 'Kontury se nepodařilo schválit', description: errorText(e), tone: 'warn' }),
    )

  const status = (x: Structure): [BadgeTone, string] =>
    done ? ['ok', 'Schváleno'] : x.d === null ? ['missing', 'Kontura nezadána'] : returned !== null ? ['caution', 'Vráceno k úpravě'] : ['info', 'Čeká na schválení']

  const summary = [
    missing.length > 0 && `${czCount(missing.length, 'struktura', 'struktury', 'struktur')} bez kontury (${missing.map((x) => x.name.split(' (')[0]).join(', ')})`,
    hidden.length > 0 && `Skryto: ${hidden.map((x) => x.name).join(', ')}`,
  ].filter(Boolean)

  return (
    <>
      <header className="flex shrink-0 items-start gap-4 border-b border-line px-6 py-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <DrawerTitle className="m-0 truncate text-h2 font-semibold text-ink">
            Kontury · kurz {course.code} · {course.siteName ?? set.regionLabel}
          </DrawerTitle>
          <DrawerDescription className="m-0 truncate text-small text-muted">
            {s.patient.lastName.toLocaleUpperCase('cs-CZ')} {s.patient.firstName} · {doctor ? `konturuje ${doctor}` : <Missing>konturující nezadán</Missing>}
          </DrawerDescription>
        </div>
        <Badge tone="none" icon={FlaskConical} className="mt-1">
          Ukázková data
        </Badge>
        {state &&
          (returned !== null && !done ? (
            <Badge tone="caution" icon={Undo2} className="mt-1">
              Vráceno k úpravě
            </Badge>
          ) : (
            <Badge tone={stepLook[state][0]} icon={state === 'current' || state === 'pending' ? Clock : undefined} className="mt-1">
              {stepLook[state][1]}
            </Badge>
          ))}
        <DrawerClose
          aria-label="Zavřít kontury"
          className="-mr-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted outline-none transition-colors duration-150 hover:bg-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ink motion-reduce:transition-none"
        >
          <X size={18} aria-hidden />
        </DrawerClose>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[18rem_minmax(0,1fr)] md:overflow-hidden">
        <aside aria-label="Struktury" className="flex min-h-0 flex-col gap-3 border-line p-4 max-md:border-b md:overflow-y-auto md:border-r">
          <StructureTree
            structures={structures}
            visible={visible}
            onVisibleChange={setVisible}
            selected={selected}
            onSelect={setSelected}
            hovered={hovered}
            onHover={setHovered}
          />
          {summary.length > 0 && (
            <p className="m-0 mt-auto border-t border-line px-1 pt-3 text-small text-muted">{summary.join(' · ')}</p>
          )}
        </aside>

        <div className="flex min-w-0 flex-col gap-4 p-4 md:overflow-y-auto">
          <section aria-label="Schéma kontur" className="rounded-lg border border-line bg-surface p-2 shadow-card">
            <ContourViewer set={set} visible={visible} selected={selected} hovered={hovered} onSelect={setSelected} onHover={setHovered} />
            <p className="m-0 mt-1 text-center text-caption text-muted">
              Schéma zepředu · {set.regionLabel}
              {set.breastSideAssumed && ' (strana prsu v datech není, kreslí se vlevo)'} · klik na konturu ji vybere
            </p>
          </section>
          {current && <StructureCard x={current} status={status(current)} />}
        </div>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-line px-6 py-3">
        <span className="text-caption text-muted">Ukázková data · struktury, objemy a dávky nejsou z TPS</span>
        <div className="ml-auto flex items-center gap-2">
          <ReturnPopover
            disabled={done || !step || returned !== null}
            onReturn={(reason) => {
              setReturned(reason)
              toast({
                title: 'Vráceno k úpravě (ukázka)',
                description: `Kurz ${course.code}${reason ? ` · důvod: ${reason}` : ''}. V této ukázce se vrácení neukládá a lékaři se nic neposílá.`,
              })
            }}
          />
          {refusal ? (
            <Tooltip
              content={refusal}
              interactive
              aria-disabled="true"
              className={cn(buttonClass(), 'aria-disabled:cursor-not-allowed aria-disabled:opacity-45 aria-disabled:active:scale-100')}
            >
              <Check aria-hidden size={18} />
              Schválit kontury
            </Tooltip>
          ) : (
            <Button
              icon={Check}
              onClick={approve}
              pendingAnnouncement="Schvaluji kontury"
              data-agent-confirm={`Schválí kontury kurzu ${course.code}, dokončí konturaci a předá plánování.`}
            >
              Schválit kontury
            </Button>
          )}
        </div>
      </footer>
    </>
  )
}

function ReturnPopover({ disabled, onReturn }: { disabled: boolean; onReturn: (reason: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger disabled={disabled} className={cn(buttonClass({ variant: 'secondary' }), 'disabled:cursor-not-allowed disabled:opacity-45')}>
        <Undo2 aria-hidden size={18} />
        Vrátit k úpravě
      </PopoverTrigger>
      <PopoverContent side="top" align="end" sideOffset={8} className="z-50 m-0 w-80 rounded-lg border border-line bg-surface p-4 text-ink shadow-pop outline-none">
        <PopoverTitle className="m-0 text-h3 font-semibold">Vrátit k úpravě</PopoverTitle>
        <PopoverDescription className="m-0 mt-1 text-small text-muted">Ukázka: vrácení se jen zobrazí tady, neukládá se a konturujícímu lékaři se nic nepošle.</PopoverDescription>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            onReturn(reason.trim())
            setReason('')
            setOpen(false)
          }}
        >
          <Field>
            <FieldLabel>Důvod</FieldLabel>
            <TextArea value={reason} placeholder="např. PTV zasahuje do plic" onValueChange={(v) => setReason(String(v))} />
          </Field>
          <div className="flex justify-end gap-2">
            <PopoverClose className={buttonClass({ variant: 'ghost', size: 'sm' })}>Zrušit</PopoverClose>
            <Button type="submit" size="sm" icon={RotateCcw} data-agent-confirm="Označí kontury jako vrácené k úpravě (jen ukázka, nic se neuloží).">
              Vrátit
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function Value({ value, unit }: { value: ReactNode; unit: string }) {
  return (
    <>
      {value} <span className="font-normal text-muted">{unit}</span>
    </>
  )
}

function StructureCard({ x, status }: { x: Structure; status: [BadgeTone, string] }) {
  const target = x.kind === 'target'
  return (
    <section aria-labelledby="structure-title" className="rounded-lg border border-line bg-surface p-4 shadow-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden className="size-3 shrink-0 rounded-xs" style={{ backgroundColor: x.color }} />
        <h3 id="structure-title" className="m-0 min-w-0 flex-1 truncate text-h3 font-semibold text-ink">
          {x.name} <span className="font-normal text-muted">· {target ? 'cílový objem' : 'rizikový orgán'}</span>
        </h3>
        <Badge tone={status[0]}>{status[1]}</Badge>
      </header>
      <dl className="m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <Fact label="Objem">{x.volume !== null ? <Value value={number(x.volume)} unit="cm³" /> : <Missing />}</Fact>
        {target ? (
          <Fact label="Předepsaná dávka">
            {x.dose ? (
              <>
                <Value value={number(x.dose.gy)} unit="Gy" /> / <Value value={x.dose.fx} unit="fx" />
              </>
            ) : (
              <Missing />
            )}
          </Fact>
        ) : (
          <Fact label="Limit dávky">{x.constraint ?? <Missing />}</Fact>
        )}
        <Fact label="Konturoval/a">{x.contouredBy ?? <Missing />}</Fact>
        <Fact label="Upraveno">{x.modified ? formatDate(x.modified) : <Missing />}</Fact>
      </dl>
    </section>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 text-body font-medium text-ink tabular-nums">{children}</dd>
    </div>
  )
}
