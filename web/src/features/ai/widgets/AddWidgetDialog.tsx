import { useEffect, useRef, useState } from 'react'
import { Database, LayoutTemplate, Plus, Sparkles, Trash2, type LucideIcon } from 'lucide-react'
import { Button, IconButton } from '../../../components/ui/Button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '../../../components/ui/Dialog'
import { PromptInputTextarea } from '../elements/prompt-input'
import { Suggestion } from '../elements/suggestion'
import { Trace, TraceLine } from '../elements/trace'
import { widgetApi, type SaveWidget, type WidgetDto } from './api'
import { generateWidget, type GenerateResult, type Progress } from './generate'
import { WidgetHtml } from './WidgetCard'

/** A card that exists but isn't on the dashboard: a prepared view or a saved widget. */
export type Available = {
  cardId: string
  title: string
  explanation: string
  widgetId?: number
}

const EXAMPLES = [
  'Kolik pacientů je po termínu, rozdělené podle kroku',
  'Moje série, které začínají ozařovat do 14 dní',
  'Počet kurzů na jednotlivých ozařovačích, které ještě nejsou naplánované',
]

const progressIcon = (label: string): LucideIcon =>
  label.includes('dotaz') ? Database : label.includes('zobrazení') ? LayoutTemplate : Sparkles

type Phase =
  | { kind: 'input' }
  | { kind: 'running'; progress: Progress[] }
  | {
      kind: 'done'
      result: Extract<GenerateResult, { ok: true }>
      progress: Progress[]
    }
  | { kind: 'failed'; reason: string; progress: Progress[] }

/**
 * „Přidat widget“: put back a prepared view or a saved widget, or describe a new one in Czech. Gemini builds it in
 * the browser (generate.ts), the preview shows the real result, and only „Přidat na nástěnku“ saves it.
 * With `editing`, the same flow replaces an existing widget.
 */
type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  available: Available[]
  editing: WidgetDto | null
  onAddExisting: (cardId: string) => void
  onSaved: (widget: WidgetDto, isNew: boolean) => void
  onDeleted: (widgetId: number) => void
}

export function AddWidgetDialog(props: Props) {
  return (
    <Dialog open={props.open} onOpenChange={(o) => props.onOpenChange(o)}>
      {/* Mounted only while open: every opening starts fresh, closing stops a running build. */}
      <DialogContent size="lg">{props.open && <Builder {...props} />}</DialogContent>
    </Dialog>
  )
}

function Builder({ onOpenChange, available, editing, onAddExisting, onSaved, onDeleted }: Props) {
  const [request, setRequest] = useState(editing?.prompt ?? '')
  const [phase, setPhase] = useState<Phase>({ kind: 'input' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const run = async () => {
    const text = request.trim()
    if (!text) return
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setSaveError(null)
    setPhase({ kind: 'running', progress: [] })
    let progress: Progress[] = []
    try {
      const result = await generateWidget(text, {
        signal: ctrl.signal,
        onProgress: (p) => {
          progress = p
          if (!ctrl.signal.aborted) setPhase({ kind: 'running', progress: p })
        },
      })
      if (ctrl.signal.aborted) return
      setPhase(result.ok ? { kind: 'done', result, progress } : { kind: 'failed', reason: result.reason, progress })
    } catch (e) {
      if (ctrl.signal.aborted) return
      setPhase({
        kind: 'failed',
        reason: e instanceof Error ? e.message : 'Widget se nepodařilo vytvořit.',
        progress,
      })
    }
  }

  const save = async () => {
    if (phase.kind !== 'done') return
    setSaving(true)
    setSaveError(null)
    const body: SaveWidget = { ...phase.result.widget, prompt: request.trim() }
    try {
      const saved = editing ? await widgetApi.update(editing.id, body) : await widgetApi.create(body)
      onSaved(saved, !editing)
      onOpenChange(false)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Uložení se nepovedlo.')
    } finally {
      setSaving(false)
    }
  }

  const running = phase.kind === 'running'
  const progress = phase.kind === 'input' ? [] : phase.progress

  return (
    <>
      <DialogTitle>{editing ? 'Upravit widget' : 'Přidat widget'}</DialogTitle>
      <DialogDescription>
        Popište česky, co chcete na nástěnce vidět. Widget se sestaví z dat aplikace a uvidíte ho jen vy.
      </DialogDescription>

      {!editing && available.length > 0 && phase.kind === 'input' && (
        <section className="mt-5">
          <h3 className="m-0 mb-2 text-label font-semibold text-muted uppercase">Vrátit na nástěnku</h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {available.map((a) => (
              <li key={a.cardId} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-body font-medium text-ink">{a.title}</p>
                  <p className="m-0 truncate text-small text-muted">{a.explanation}</p>
                </div>
                {confirmDelete === a.widgetId ? (
                  // Deleting can't be undone, so it asks once more, in place.
                  <>
                    <span className="text-small text-ink-2">Smazat natrvalo?</span>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(null)}>
                      Ponechat
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="text-warn"
                      onClick={async () => {
                        await widgetApi.remove(a.widgetId!)
                        setConfirmDelete(null)
                        onDeleted(a.widgetId!)
                      }}
                    >
                      Smazat
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="secondary" icon={Plus} onClick={() => onAddExisting(a.cardId)}>
                      Přidat
                    </Button>
                    {a.widgetId != null && (
                      <IconButton
                        icon={Trash2}
                        size="sm"
                        aria-label={`Smazat widget ${a.title}`}
                        onClick={() => setConfirmDelete(a.widgetId!)}
                      />
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-5 flex flex-col gap-3">
        {!editing && available.length > 0 && phase.kind === 'input' && (
          <h3 className="m-0 text-label font-semibold text-muted uppercase">Nový widget</h3>
        )}
        <div className="rounded-lg bg-subtle p-1.5 outline-1 outline-transparent transition-[outline-color] duration-150 focus-within:outline-line-strong motion-reduce:transition-none">
          <PromptInputTextarea
            value={request}
            onValueChange={setRequest}
            onSubmit={() => !running && void run()}
            placeholder="Např. kolik pacientů je po termínu podle kroku"
            label="Co chcete vidět"
          />
        </div>
        {phase.kind === 'input' && !request && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((e) => (
              <Suggestion key={e} suggestion={e} onPick={setRequest} />
            ))}
          </div>
        )}
      </section>

      {progress.length > 0 && (
        <div className="mt-4" aria-live="polite">
          <Trace>
            {progress.map((p, i) => (
              <TraceLine
                key={i}
                icon={progressIcon(p.label)}
                status={p.status}
                title={p.label}
                description={
                  [p.count > 1 ? `${p.count}×` : null, p.status === 'error' ? null : p.detail].filter(Boolean).join(' · ') || undefined
                }
              />
            ))}
          </Trace>
        </div>
      )}

      {phase.kind === 'failed' && (
        <p role="alert" className="m-0 mt-4 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
          {phase.reason}
        </p>
      )}

      {phase.kind === 'done' && (
        <section aria-label="Náhled widgetu" className="mt-5 rounded-lg border border-line p-5">
          <h3 className="m-0 text-h3 font-semibold text-ink">{phase.result.widget.title}</h3>
          <p className="m-0 mt-0.5 text-small text-muted">{phase.result.widget.explanation}</p>
          <div className="mt-3 max-h-96 overflow-auto">
            <WidgetHtml html={phase.result.html} />
          </div>
        </section>
      )}

      {saveError && (
        <p role="alert" className="m-0 mt-4 rounded-md bg-warn-bg px-3 py-2.5 text-small text-ink">
          {saveError}
        </p>
      )}

      <DialogFooter>
        {running ? (
          <Button variant="secondary" onClick={() => (abort.current?.abort(), setPhase({ kind: 'input' }))}>
            Zastavit
          </Button>
        ) : phase.kind === 'done' ? (
          <>
            <Button variant="secondary" onClick={() => void run()}>
              Zkusit znovu
            </Button>
            <Button onClick={save} disabled={saving}>
              {editing ? 'Uložit změny' : 'Přidat na nástěnku'}
            </Button>
          </>
        ) : (
          <Button icon={Sparkles} onClick={() => void run()} disabled={!request.trim()}>
            {phase.kind === 'failed' ? 'Zkusit znovu' : 'Vytvořit widget'}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
