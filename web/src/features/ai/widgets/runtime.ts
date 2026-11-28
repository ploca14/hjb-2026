/**
 * What AI widget HTML needs in the page, loaded only when the AI dashboard opens (core pages never pay for it):
 *
 * 1. UI SDK web components (`<ui-tabs>`, `<ui-meter>` …). Importing an entry defines its elements; the agent entry lets
 *    the assistant see them.
 * 2. UI SDK's default look (web.css), scoped to `.ai-widget`: it styles `[data-slot]` selectors that our React UI SDK
 *    parts share, so unscoped it would restyle the app. Its `--ui-*` tokens are mapped to the MOÚ tokens.
 * 3. The Tailwind browser runtime, for the classes Gemini writes (the build only knows classes in our source). Pinned
 *    to the app's Tailwind version, with our `@theme` tokens and without a second Preflight.
 */
import '@ui-sdk/web/tabs'
import '@ui-sdk/web/tooltip'
import '@ui-sdk/web/meter'
import '@ui-sdk/web/progress'
import '@ui-sdk/web/accordion'
import '@ui-sdk/web/collapsible'
import '@ui-sdk/web/timeline'
import '@ui-sdk/web/separator'
import '@ui-sdk/web/avatar'
import '@ui-sdk/web/agent'
import webCss from '../../../../node_modules/@ui-sdk/web/browser/web.css?raw'
import appCss from '../../../index.css?raw'

const TAILWIND_BROWSER = 'https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.3.5'

/** The `@theme { … }` block of index.css, so widget classes use the same tokens as the app. */
export function themeBlock(): string {
  const start = appCss.indexOf('@theme {')
  if (start < 0) return ''
  let depth = 0
  for (let i = start; i < appCss.length; i++) {
    if (appCss[i] === '{') depth++
    else if (appCss[i] === '}' && --depth === 0) return appCss.slice(start, i + 1)
  }
  return ''
}

/** web.css with every rule limited to `.ai-widget`, and its root tokens set on the widget instead. */
function scopedWebCss(): string {
  // web.css is one `@layer ui-sdk { … }` block. The app declares `ui-sdk` first (lowest), under Tailwind's Preflight,
  // which would reset the tabs' buttons. Widgets get it in `components`: above Preflight, below utility classes.
  const body = webCss
    .replace(/:where\(:root,\s*:host\)/g, ':scope')
    .replace(/^@layer ui-sdk\s*\{/, '@layer components {\n@scope (.ai-widget) {')
  const tokens = `
@scope (.ai-widget) {
  :scope {
    --ui-background: var(--color-surface);
    --ui-foreground: var(--color-ink);
    --ui-muted: var(--color-subtle);
    --ui-muted-foreground: var(--color-muted);
    --ui-border: var(--color-line);
    --ui-input: var(--color-line-strong);
    --ui-primary: var(--color-action);
    --ui-primary-foreground: var(--color-on-strong);
    --ui-destructive: var(--color-warn);
    --ui-radius: var(--radius-sm);
    --ui-font-sans: var(--font-sans);
    --ui-font-size: var(--text-small);
    color-scheme: light;
  }
}`
  // web.css underlines links; in widgets a link is a patient name in a list, underlined only on hover (utility class).
  const links = `@layer components { @scope (.ai-widget) { :scope a { color: inherit; text-decoration-line: none; } } }`
  return `${body}\n}\n${tokens}\n${links}`
}

let loaded = false

export function loadWidgetRuntime() {
  if (loaded || typeof document === 'undefined') return
  loaded = true

  const ui = document.createElement('style')
  ui.dataset.aiWidgets = 'ui-sdk-web'
  ui.textContent = scopedWebCss()
  document.head.appendChild(ui)

  // Read by the Tailwind runtime. An explicit @import means it does not add Preflight on top of the app's own.
  const tw = document.createElement('style')
  tw.type = 'text/tailwindcss'
  tw.dataset.aiWidgets = 'tailwind'
  tw.textContent = `@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n${themeBlock()}`
  document.head.appendChild(tw)

  const script = document.createElement('script')
  script.src = TAILWIND_BROWSER
  script.dataset.aiWidgets = 'tailwind'
  document.head.appendChild(script)
}
