import { BotAvatar, type BotAvatarState } from 'bot-avatars'

/**
 * The AI's face: a square of glossy MOÚ-orange plastic, the same in the assistant pill and the widget builder.
 * It works (hops, spins) while the model is busy.
 */
export function Bot({ state = 'default', size = 28 }: { state?: BotAvatarState; size?: number }) {
  // Orange, not MOÚ's #f04600: under plastic shading and the library's default saturation that one reads as red.
  return (
    <BotAvatar type="square" shading="plastic" color="#ff8a00" saturation={1.2} state={state} size={size} aria-hidden className="shrink-0" />
  )
}
