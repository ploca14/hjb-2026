import type { Schemas } from '../../app/api'
import { Select } from '../../components/ui/Select'
import { toast } from '../../components/ui/toast'
import { errorText } from '../../ui/errors'
import { useLookups, useUpdateCourse } from '../series/queries'

type Course = Schemas['CourseDto']

/**
 * „Doplnit techniku“: sets the technique of a course that has none, which is what tells the server whether QA is
 * needed. Saves on change (the whole course goes back, only the technique differs).
 */
export function TechniquePicker({ c }: { c: Course }) {
  const { data: lookups } = useLookups()
  const update = useUpdateCourse()
  const options = (lookups?.techniques ?? []).filter((t) => t.isActive).map((t) => ({ value: String(t.id), label: t.name, detail: t.requiresVerification ? 'vyžaduje QA' : 'bez QA' }))
  const set = (value: string | null) => {
    if (!value) return
    const name = options.find((o) => o.value === value)?.label
    update
      .mutateAsync({
        id: c.id,
        body: {
          siteId: c.siteId,
          techniqueId: Number(value),
          machineId: c.machineId,
          isPlanned: c.isPlanned,
          isVerified: c.isVerified,
          isActive: c.isActive,
          note: c.note,
          reason: 'Technika doplněna',
        },
      })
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
        data-agent-confirm={`Hned uloží techniku kurzu ${c.code}; podle ní se určí, zda je potřeba QA.`}
      />
    </span>
  )
}
