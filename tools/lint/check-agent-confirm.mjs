#!/usr/bin/env node
// Every control that saves data carries data-agent-confirm="<Czech sentence>", so the AI assistant asks the person
// before pressing it (UI SDK "Mark What Needs a Person"). See AGENTS.md § Conventions.
//
// Heuristic: in web/src/**/*.tsx outside components/ui and features/ai (the assistant's own UI, which never writes core data), a JSX element is a saving control when it is a submit button
// (type="submit") or when its onClick / onChange / onValueChange / onSelect / onCheckedChange / onPressedChange handler calls
// mutate / mutateAsync / api.POST|PUT|PATCH|DELETE, directly or through a function declared in the same file.
// It passes when the element or a JSX ancestor in the same file has data-agent-confirm, or when one of the three
// lines above it has a comment `agent-confirm-ok: <why>` (a harmless save, like a view preference).
//
// Usage: node tools/lint/check-agent-confirm.mjs            check web/src
//        node tools/lint/check-agent-confirm.mjs --self-test check the fixtures in tools/lint/fixtures
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const ts = createRequire(join(root, 'web', 'package.json'))('typescript')

const HANDLERS = new Set(['onClick', 'onChange', 'onValueChange', 'onSelect', 'onCheckedChange', 'onPressedChange'])
const SAVE_METHODS = new Set(['mutate', 'mutateAsync'])
const HTTP = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

function attrs(el) {
  const map = new Map()
  for (const a of el.attributes.properties) if (ts.isJsxAttribute(a)) map.set(a.name.getText(), a)
  return map
}

export function check(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const lines = text.split('\n')

  // Functions declared anywhere in the file, by name: `const save = () => …` and `function save() {}`.
  const fns = new Map()
  const collect = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)))
      fns.set(n.name.text, n.initializer)
    if (ts.isFunctionDeclaration(n) && n.name) fns.set(n.name.text, n)
    ts.forEachChild(n, collect)
  }
  collect(sf)

  // The save call a node makes ("update.mutateAsync"), following local function names a few levels deep.
  const saveCall = (node, depth = 0, seen = new Set()) => {
    let found = null
    const visit = (n) => {
      if (found) return
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const m = n.expression.name.text
        const obj = n.expression.expression.getText()
        if (SAVE_METHODS.has(m) || (HTTP.has(m) && /(^|\.)api$/.test(obj))) return void (found = `${obj}.${m}`)
      }
      if (ts.isIdentifier(n) && depth < 4 && fns.has(n.text) && !seen.has(n.text)) {
        seen.add(n.text)
        const inner = saveCall(fns.get(n.text), depth + 1, seen)
        if (inner) return void (found = inner)
      }
      ts.forEachChild(n, visit)
    }
    visit(node)
    return found
  }

  const marked = (el) => {
    for (let n = el; n; n = n.parent) {
      const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n) ? n : null
      if (open && attrs(open).has('data-agent-confirm')) return true
    }
    return false
  }

  const problems = []
  const visit = (n) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const a = attrs(n)
      const type = a.get('type')?.initializer
      let why = type && ts.isStringLiteral(type) && type.text === 'submit' ? 'is a submit button' : null
      for (const [name, attr] of a) {
        if (why || !HANDLERS.has(name) || !attr.initializer) continue
        const call = saveCall(attr.initializer)
        if (call) why = `${name} calls ${call}`
      }
      const line = sf.getLineAndCharacterOfPosition(n.getStart()).line
      const waived = lines.slice(Math.max(0, line - 3), line + 1).some((l) => l.includes('agent-confirm-ok:'))
      if (why && !waived && !marked(n)) {
        const tag = n.tagName.getText()
        problems.push(
          `${file}:${line + 1}: <${tag}> ${why} but has no data-agent-confirm. ` +
            `Add data-agent-confirm="<česká věta, co se uloží>" to this <${tag}> (or a wrapping element), e.g. data-agent-confirm="Uloží nové datum zahájení.". ` +
            `In a confirm dialog put it on the confirming button, not the trigger. If the save is harmless (a view preference), ` +
            `put a comment "agent-confirm-ok: <why>" on the line above instead.`,
        )
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return problems
}

function run(files) {
  const problems = files.flatMap((f) => check(relative(root, f), readFileSync(f, 'utf8')))
  return problems
}

if (process.argv.includes('--self-test')) {
  const dir = join(here, 'fixtures')
  const bad = run([join(dir, 'unmarked.tsx')])
  const good = run([join(dir, 'marked.tsx')])
  const ok = bad.length === 4 && good.length === 0
  if (!ok) {
    console.error(`check-agent-confirm self-test FAILED: unmarked.tsx gave ${bad.length} problems (want 4), marked.tsx gave ${good.length} (want 0)`)
    for (const p of [...bad, ...good]) console.error('  ' + p)
    process.exit(1)
  }
  console.log('check-agent-confirm self-test: ok (4 flagged in unmarked.tsx, 0 in marked.tsx)')
} else {
  const src = join(root, 'web', 'src')
  const skip = [join('components', 'ui'), join('features', 'ai')]
  const files = walk(src).filter((f) => !skip.some((d) => relative(src, f).startsWith(d)))
  const problems = run(files)
  if (problems.length) {
    console.error(problems.join('\n'))
    console.error(`\ncheck-agent-confirm: ${problems.length} saving control(s) without data-agent-confirm (AGENTS.md § Conventions).`)
    process.exit(1)
  }
  console.log(`check-agent-confirm: ok (${files.length} files)`)
}
