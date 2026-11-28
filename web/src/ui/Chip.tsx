import type { ButtonHTMLAttributes } from 'react'

export function Chip({ active, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-action ${
        active ? 'border-action bg-action font-bold text-white' : 'border-line bg-white text-ink hover:border-action'
      } ${className}`}
      {...props}
    />
  )
}
