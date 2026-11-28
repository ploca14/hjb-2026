/**
 * What AI widget HTML needs in the page, loaded only when the AI dashboard opens (core pages never pay for it):
 *
 * 1. UI SDK web components (`<ui-tabs>`, `<ui-meter>` …). Importing an entry defines its elements; the agent entry lets
 *    the assistant see them.
 * 2. UI SDK's default look (web.css), scoped to `.ai-widget`: it styles `[data-slot]` selectors that our React UI SDK
 *    parts share, so unscoped it would restyle the app. Its `--ui-*` tokens are mapped to the MOÚ tokens.
 * 3. CSS for the Tailwind classes Gemini writes (the app's build only knows classes in our source). Tailwind's own
 *    compiler, the app's version and our `@theme` tokens, without a second Preflight. It runs only for the HTML of a
 *    widget when it is shown (`styleWidgetHtml`), not over the whole page: the CDN browser runtime we had before
 *    watched every DOM change in the document (dragging, resizing, typing) and rescanned it.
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
import twThemeCss from '../../../../node_modules/tailwindcss/theme.css?raw'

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
let sheet: HTMLStyleElement | null = null

export function loadWidgetRuntime() {
  if (loaded || typeof document === 'undefined') return
  loaded = true

  const ui = document.createElement('style')
  ui.dataset.aiWidgets = 'ui-sdk-web'
  ui.textContent = scopedWebCss()
  document.head.appendChild(ui)

  sheet = document.createElement('style')
  sheet.dataset.aiWidgets = 'tailwind'
  document.head.appendChild(sheet)
  // Start loading the compiler now, so the first widget doesn't wait for it.
  void tailwind()
}

let compiler: Promise<(candidates: string[]) => string> | null = null

/** Tailwind's compiler with our theme. An explicit @import means it does not add Preflight on top of the app's own. */
function tailwind() {
  const input = [
    '@import "tailwindcss/theme.css" layer(theme);',
    '@import "tailwindcss/utilities.css" layer(utilities);',
    themeBlock(),
  ].join('\n')
  compiler ??= import('tailwindcss')
    .then(({ compile }) =>
      compile(input, {
        loadStylesheet: async (id, base) => ({
          path: id,
          base,
          content: id === 'tailwindcss/theme.css' ? twThemeCss : '@tailwind utilities;',
        }),
      }),
    )
    .then((c) => (candidates: string[]) => scopeUtilities(c.build(candidates)))
    .catch((e) => {
      compiler = null
      throw e
    })
  return compiler
}

/**
 * Limits the generated utilities to widgets. They share the `utilities` layer with the app's and come later, so an
 * unscoped `.flex` would beat the app's `md:hidden` (same specificity) and, for one, show the mobile header on desktop.
 */
function scopeUtilities(css: string): string {
  const open = css.indexOf('@layer utilities {')
  if (open < 0) return css
  const start = css.indexOf('{', open) + 1
  let depth = 1
  let i = start
  for (; i < css.length && depth > 0; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') depth--
  }
  const end = i - 1
  return `${css.slice(0, start)} @scope (.ai-widget) {${css.slice(start, end)}} ${css.slice(end)}`
}

/** Every token of every class attribute in the HTML. */
function classesIn(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
    for (const c of (m[1] ?? m[2]).split(/\s+/)) if (c) out.push(c)
  return out
}

const seen = new Set<string>()

/**
 * Adds CSS for the classes in this widget's HTML that no widget on the page has used yet. Tailwind's build is
 * incremental: it remembers every class it was given and returns the CSS for all of them, so one sheet is enough.
 */
export async function styleWidgetHtml(html: string) {
  const fresh = classesIn(html).filter((c) => !seen.has(c))
  if (fresh.length === 0) return
  for (const c of fresh) seen.add(c)
  try {
    const build = await tailwind()
    if (sheet) sheet.textContent = build(fresh)
  } catch {
    // Without the compiler the widget still shows, unstyled; the next widget tries again.
    for (const c of fresh) seen.delete(c)
  }
}
