import { BotAvatar, type BotAvatarState } from 'bot-avatars'

/**
 * The AI's face: a square of glossy MOÚ-orange plastic, the same in the assistant pill and the widget builder.
 * It works (hops, spins) while the model is busy.
 */
export function Bot({
  state = 'default',
  size = 28,
  calm = false,
  paused,
  instant = false,
}: {
  state?: BotAvatarState
  size?: number
  calm?: boolean
  paused?: boolean
  /** shown at once when drawn, without the library's own 0.3 s fade in (for a copy standing in for a bot already on screen) */
  instant?: boolean
}) {
  // Orange, not MOÚ's #f04600: under plastic shading and the library's default saturation that one reads as red.
  // calm: the resting pill seen all day long, so it only blinks: no idle jumps, barely a head turn, no pointer play.
  return (
    <BotAvatar
      type="square"
      shading="plastic"
      color="#ff8a00"
      saturation={1.2}
      state={state}
      size={size}
      jumpEvery={calm ? 0 : undefined}
      turn={calm ? 0.25 : undefined}
      interactive={calm ? false : undefined}
      paused={paused}
      style={instant ? { transition: 'none' } : undefined}
      aria-hidden
      className="shrink-0"
    />
  )
}
