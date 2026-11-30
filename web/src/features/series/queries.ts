import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, unwrap, type Schemas } from '../../app/api'

export type SeriesFilter = NonNullable<Schemas['SeriesFilter']>
export type SeriesListItem = Schemas['SeriesListItemDto']
export type SeriesDetail = Schemas['SeriesDetailDto']
export type WorkflowStep = Schemas['WorkflowStep']

export type SeriesQuery = {
  filter: SeriesFilter
  machineId?: number
  search?: string
  page?: number
  pageSize?: number
  sort?: NonNullable<Schemas['SeriesSort']>
}

export function useSeriesList(q: SeriesQuery, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['series', 'list', q],
    queryFn: () =>
      unwrap(
        api.GET('/api/series', {
          params: {
            query: {
              filter: q.filter,
              machineId: q.machineId,
              search: q.search || undefined,
              page: q.page ?? 1,
              pageSize: q.pageSize ?? 50,
              sort: q.sort ?? 'StartDate',
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    // Every series change invalidates ['series'], so a cached list is current. Without this, each view switch and
    // each return from a detail refetched all 500 rows and re-rendered the whole board or table a second time.
    staleTime: 30_000,
  })
}

export function useLookups() {
  return useQuery({
    queryKey: ['lookups'],
    queryFn: () => unwrap(api.GET('/api/lookups')),
    staleTime: 5 * 60_000,
  })
}

export function useSeriesDetail(id: number) {
  return useQuery({
    queryKey: ['series', 'detail', id],
    queryFn: () => unwrap(api.GET('/api/series/{id}', { params: { path: { id } } })),
  })
}

/** After any series change: refresh lists, KPIs, history and the integration log. */
export function useSeriesChanged() {
  const qc = useQueryClient()
  return (detail?: SeriesDetail) => {
    if (detail) qc.setQueryData(['series', 'detail', detail.id], detail)
    qc.invalidateQueries({ queryKey: ['series'] })
    qc.invalidateQueries({ queryKey: ['history'] })
    qc.invalidateQueries({ queryKey: ['integration-log'] })
    qc.invalidateQueries({ queryKey: ['outbox'] })
  }
}

export function useAssignStep() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ stepId, assigneeUserId }: { stepId: number; assigneeUserId: number | null }) =>
      unwrap(api.POST('/api/steps/{id}/assign', { params: { path: { id: stepId } }, body: { assigneeUserId, reason: null } })),
    onSuccess: changed,
  })
}

export function useCompleteStep() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ stepId, nextAssigneeUserId }: { stepId: number; nextAssigneeUserId?: number | null }) =>
      unwrap(
        api.POST('/api/steps/{id}/complete', {
          params: { path: { id: stepId } },
          body: { nextAssigneeUserId: nextAssigneeUserId ?? null, reason: null },
        }),
      ),
    onSuccess: changed,
  })
}

/** Returns done step(s) to Open (undo a mistaken Hotovo), one after another; resolves with the last detail. */
export async function reopenSteps(stepIds: number[], reason: string) {
  let detail: SeriesDetail | undefined
  for (const id of stepIds) detail = await unwrap(api.POST('/api/steps/{id}/reopen', { params: { path: { id } }, body: { reason } }))
  return detail
}

export function useReopenStep() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ stepId, reason }: { stepId: number; reason: string }) => reopenSteps([stepId], reason),
    onSuccess: changed,
  })
}

export function useUpdateSeries() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Schemas['UpdateSeriesRequest'] }) =>
      unwrap(api.PUT('/api/series/{id}', { params: { path: { id } }, body })),
    onSuccess: changed,
  })
}

export function useAddCourse() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Schemas['CreateCourseRequest'] }) =>
      unwrap(api.POST('/api/series/{id}/courses', { params: { path: { id } }, body })),
    onSuccess: changed,
  })
}

/** PUT /api/courses/{id}: the whole course (site, technique, machine, flags, note) plus an optional reason for the history. */
export function useUpdateCourse() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ id, body }: { id: number; body: Schemas['UpdateCourseRequest'] }) =>
      unwrap(api.PUT('/api/courses/{id}', { params: { path: { id } }, body })),
    onSuccess: changed,
  })
}

/**
 * Sets one course's technique. `PUT /api/courses/{id}` writes the whole course, so the course is read again right
 * before the call and only the technique differs: a machine moved or a flag set by somebody else in the meantime stays.
 * The version comes from that fresh read, so a save is refused (409 ConcurrencyConflict) only if the course changes
 * between the read and the write.
 */
export function useSetCourseTechnique() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: async ({ seriesId, courseId, techniqueId, reason }: { seriesId: number; courseId: number; techniqueId: number; reason: string }) => {
      const fresh = await unwrap(api.GET('/api/series/{id}', { params: { path: { id: seriesId } } }))
      const c = fresh.courses.find((x) => x.id === courseId)
      if (!c) throw new Error('Kurz už v sérii není.')
      return unwrap(
        api.PUT('/api/courses/{id}', {
          params: { path: { id: courseId } },
          body: { siteId: c.siteId, techniqueId, machineId: c.machineId, isPlanned: c.isPlanned, isVerified: c.isVerified, isActive: c.isActive, note: c.note, reason, version: c.version },
        }),
      )
    },
    onSuccess: changed,
  })
}

/** `version` is the series' `version` as the person saw it; a colleague's change in between is a 409 ConcurrencyConflict. */
export function useArchiveSeries() {
  const changed = useSeriesChanged()
  return useMutation({
    mutationFn: ({ id, isArchived, version }: { id: number; isArchived: boolean; version: string }) =>
      unwrap(api.POST('/api/series/{id}/archive', { params: { path: { id } }, body: { isArchived, reason: null, version } })),
    onSuccess: changed,
    // After a conflict the screen shows the series as it is now, so the next click carries the current version.
    onError: (e) => {
      if (e instanceof ApiError && e.isConflict) changed()
    },
  })
}

/** Soft delete (admin, `series.delete`): the reason is mandatory; `deletePatient` also deletes the patient when this was their last series. */
export function useDeleteSeries() {
  const changed = useSeriesChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, reason, patientId }: { id: number; reason: string; patientId?: number }) => {
      await unwrap(api.DELETE('/api/series/{id}', { params: { path: { id } }, body: { reason } }))
      if (patientId !== undefined) await unwrap(api.DELETE('/api/patients/{id}', { params: { path: { id: patientId } }, body: { reason } }))
    },
    onSuccess: () => {
      changed()
      qc.invalidateQueries({ queryKey: ['deleted-series'] })
    },
  })
}

export function useRestoreSeries() {
  const changed = useSeriesChanged()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => unwrap(api.POST('/api/series/{id}/restore', { params: { path: { id } } })),
    onSuccess: () => {
      changed()
      qc.invalidateQueries({ queryKey: ['deleted-series'] })
    },
  })
}
