import { expect, test } from '@playwright/test'
import { duplicateIds, scenarios } from './scenarios'

// No browser, no backend: the scenario list itself. Runs with the other mocked suites (mock.config.ts).
test('scenario ids and their numbers are unique', () => {
  expect(duplicateIds(scenarios)).toEqual([])
  expect(duplicateIds([{ id: '13-a' }, { id: '13-b' }, { id: '14-c' }, { id: '14-c' }])).toEqual(['13-b (same number as 13-a)', '14-c (same id as 14-c)', '14-c (same number as 14-c)'])
})
