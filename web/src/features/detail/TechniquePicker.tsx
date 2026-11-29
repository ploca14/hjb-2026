import type { Schemas } from '../../app/api'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { useLookups, useSetCourseTechnique } from '../series/queries'

type Course = Schemas['CourseDto']

/**
 * „Doplnit techniku“: sets the technique of a course that has none, which is what tells the server whether QA is
 * needed. Saves on change (the whole course goes back, only the technique differs).
 */
export function TechniquePicker({ c, seriesId, seriesCode }: { c: Course; seriesId: number; seriesCode: string }) {
  const { data: lookups } = useLookups()
  const update = useSetCourseTechnique()
  const options = (lookups?.techniques ?? []).filter((t) => t.isActive).map((t) => ({ value: String(t.id), label: t.name, detail: t.requiresVerification ? 'vyžaduje QA' : 'bez QA' }))
  const set = (value: string | null) => {
    if (!value) return
    const name = options.find((o) => o.value === value)?.label
    update.mutateAsync({ seriesId, courseId: c.id, techniqueId: Number(value), reason: 'Technika doplněna' })
      .then(
        () => toast({ title: `Kurz ${c.code}: technika ${name}`, tone: 'ok' }),
        (e) => toast({ title: 'Techniku se nepodařilo uložit', description: errorText(e), tone: 'warn' }),
      )
  }
  return (
    <span onClick={(e) => e.stopPropagation()} className="contents">
      <Select
        label={`Technika kurzu ${c.code}`}
        placeholder="Doplnit techniku"
        options={options}
        value={null}
        onValueChange={set}
        disabled={update.isPending}
        data-agent-confirm={`Hned uloží techniku kurzu ${c.code} série ${seriesCode}; podle ní se určí, zda je potřeba QA.`}
      />
    </span>
  )
}
