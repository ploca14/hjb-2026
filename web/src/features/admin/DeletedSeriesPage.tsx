import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArchiveRestore, Trash2 } from 'lucide-react'
import { api, unwrap, type Schemas } from '../../app/api'
import { PageHeader } from '../../components/shell/PageHeader'
import { DataTable, type DataTableColumn } from '../../components/table/DataTable'
import { Button } from '../../components/ui/Button'
import { Pill } from '../../components/ui/Pill'
import { toast } from '../../components/ui/toast'
import { formatDateTime } from '../../ui/format'
import { useRestoreSeries } from '../series/queries'
import { EmptyState, ErrorNotice, TableSkeleton } from './pageKit'
import { toastError } from './toastError'

type Deleted = Schemas['DeletedSeriesDto']

/** Správa → Smazané série (`series.delete`): the soft-deleted series with who deleted them and why; restoring brings one back. */
export function DeletedSeriesPage() {
  const qc = useQueryClient()
  const list = useQuery({ queryKey: ['deleted-series'], queryFn: () => unwrap(api.GET('/api/series/deleted')) })
  const restore = useRestoreSeries()
  const restoreOne = useMutation({
    mutationFn: (d: Deleted) => restore.mutateAsync(d.id).then(() => d),
    onSuccess: (d) => {
      toast({ title: 'Série obnovena', description: `Série ${d.code} · ${d.lastName} ${d.firstName}`, tone: 'ok' })
      qc.invalidateQueries({ queryKey: ['deleted-series'] })
    },
    onError: (e) => toastError('Sérii se nepodařilo obnovit', e),
  })

  const columns: DataTableColumn<Deleted>[] = [
    {
      id: 'patient',
      header: 'Pacient',
      sortValue: (d) => `${d.lastName} ${d.firstName}`,
      text: (d) => `${d.lastName} ${d.firstName} ${d.birthNumber}`,
      cell: (d) => (
        <div className="flex flex-col leading-tight">
          <span className="font-semibold">
            {d.lastName} {d.firstName}
          </span>
          <span className="text-caption text-muted tabular-nums">{d.birthNumber}</span>
        </div>
      ),
    },
    {
      id: 'series',
      header: 'Série',
      sortValue: (d) => d.code,
      cell: (d) => (
        <span className="inline-flex items-center gap-2">
          {d.code}
          {d.patientDeleted && <Pill tone="warn">pacient smazán</Pill>}
        </span>
      ),
    },
    {
      id: 'deleted',
      header: 'Smazáno',
      sortValue: (d) => d.deletedAt ?? '',
      text: (d) => `${d.deletedAt ? formatDateTime(d.deletedAt) : ''} ${d.deletedBy ?? ''}`,
      cell: (d) => (
        <div className="flex flex-col leading-tight">
          <span className="tabular-nums">{d.deletedAt ? formatDateTime(d.deletedAt) : '–'}</span>
          <span className="text-caption text-muted">{d.deletedBy}</span>
        </div>
      ),
    },
    {
      id: 'reason',
      header: 'Důvod',
      className: 'w-full',
      text: (d) => d.reason ?? '',
      cellTitle: (d) => d.reason ?? '',
      cell: (d) => <span className="block max-w-[32rem] truncate whitespace-nowrap">{d.reason ?? '–'}</span>,
    },
    {
      id: 'restore',
      header: '',
      align: 'end',
      cell: (d) => (
        <Button
          size="sm"
          variant="secondary"
          icon={ArchiveRestore}
          disabled={restoreOne.isPending}
          onClick={() => restoreOne.mutateAsync(d).catch(() => undefined)}
          data-agent-confirm={`Obnoví smazanou sérii ${d.code} pacienta ${d.lastName} ${d.firstName}${d.patientDeleted ? ' i s pacientem' : ''}.`}
        >
          Obnovit
        </Button>
      ),
    },
  ]

  return (
    <>
      <PageHeader title="Smazané série" subtitle="Série označené jako smazané; nic se nemaže fyzicky a správce je může obnovit" />
      <div className="flex flex-col gap-4">
        {list.error && <ErrorNotice error={list.error} />}
        {list.isLoading && <TableSkeleton cols={5} />}
        {list.data && (
          <DataTable
            label="Smazané série"
            columns={columns}
            rows={list.data}
            getRowId={(d) => d.id}
            rowLabel={(d) => `${d.lastName} ${d.firstName} · ${d.code}`}
            empty={<EmptyState icon={Trash2} title="Žádné smazané série" hint="Sérii smažete v jejím detailu v nabídce ⋯." />}
          />
        )}
      </div>
    </>
  )
}
