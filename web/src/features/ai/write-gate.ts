import { registerWritePolicy } from '../../app/writeGate'

/**
 * "The agent can't save without the person" as a guarantee, not a naming convention. While an agent turn runs, the
 * core's write gate (app/writeGate.ts) asks this policy about every write, and it lets one through only when:
 *
 * 1. the person approved the step that is running: they pressed „Potvrdit“ on the card for it, which opens a grant
 *    for that one step. The grant closes as soon as the agent's next step runs, 3 s after the `act` call ends, or
 *    with the turn; or
 * 2. the person is in control: they took over (a real click, key or change on the page stops the turn, so what
 *    they then save is theirs), or the turn is a guide, in which the agent can't touch the page at all.
 *
 * Anything else during a turn – a save the agent triggered on a control nobody marked or named as saving – is
 * blocked in the browser and reported back to the agent and the bar. Card names and `data-agent-confirm` marks
 * still decide which steps ask (and what the card says); safety no longer depends on them being right.
 */

export const BLOCKED = 'Uložení bylo zablokováno: chybí schválení člověka.'

/**
 * Writes that only change the signed-in person's own view state; the core marks the controls behind them
 * `agent-confirm-ok` (opening an upozornění marks it read). They don't change any series.
 */
const HARMLESS = /^\/api\/notifications\/(\d+\/read|read-all)$/

const GRANT_AFTER_ACT_MS = 3000

type Turn = { personInControl: () => boolean }

let turn: Turn | null = null
let grantOpen = false
let grantTimer: ReturnType<typeof setTimeout> | undefined
const blocked: string[] = []

function closeGrant() {
  grantOpen = false
  clearTimeout(grantTimer)
  grantTimer = undefined
}

function policy(request: Request): true | string {
  if (!turn || grantOpen || turn.personInControl()) return true
  const url = new URL(request.url, window.location.origin)
  if (HARMLESS.test(url.pathname)) return true
  blocked.push(`${request.method} ${url.pathname}`)
  return BLOCKED
}

/** Starts guarding the agent's turn; the returned function ends it. */
export function guardAgentTurn(personInControl: () => boolean): () => void {
  const own: Turn = { personInControl }
  turn = own
  closeGrant()
  blocked.length = 0
  const unregister = registerWritePolicy(policy)
  return () => {
    unregister()
    if (turn === own) {
      turn = null
      closeGrant()
    }
  }
}

/** The person approved the step about to run: its writes may go out. */
export function grantStep() {
  closeGrant()
  grantOpen = true
}

/** The agent runs a step nobody approved (or the person refused one): no write may ride on an earlier approval. */
export function revokeGrant() {
  closeGrant()
}

/** The `act` call ended: give the approved step's last write a moment, then close the grant. */
export function settleGrant() {
  if (!grantOpen) return
  clearTimeout(grantTimer)
  grantTimer = setTimeout(closeGrant, GRANT_AFTER_ACT_MS)
}

/** Writes blocked since the last call ("POST /api/steps/12/assign"). */
export function takeBlockedWrites(): string[] {
  return blocked.splice(0)
}
