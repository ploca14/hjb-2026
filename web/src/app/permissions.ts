/** Mirror of src/RtCareFlow.App/Auth/Permissions.cs (codes only). */
export const P = {
  seriesRead: 'series.read',
  seriesEdit: 'series.edit',
  seriesAssign: 'series.assign',
  stepComplete: 'step.complete',
  stepOverride: 'step.override',
  archiveManage: 'archive.manage',
  intakeRead: 'intake.read',
  intakeConfirm: 'intake.confirm',
  dashboardRead: 'dashboard.read',
  usersManage: 'users.manage',
  rolesManage: 'roles.manage',
  dataIssuesManage: 'dataissues.manage',
  outboxRead: 'outbox.read',
  outboxManage: 'outbox.manage',
  jobsRun: 'jobs.run',
  lookupsManage: 'lookups.manage',
} as const
