import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// Teach tailwind-merge our custom font-size tokens, otherwise it treats `text-body` etc. as colours
// and drops `text-ink` / `text-on-strong` that sit next to them.
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ['display', 'h1', 'h2', 'h3', 'body', 'small', 'caption', 'label'] } },
})

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
