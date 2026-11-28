import appCss from '../../../index.css?raw'

/** The `@theme { … }` block of index.css, so widget classes and the builder's prompt use the same tokens as the app. */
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
