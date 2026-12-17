import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { digestProgress, groupLine, kvtCommand, sessionLog, toolLine } from './parse'

const LOG = 'Sessions/2026-10-08 Queue.md'
const LECTURE = 'Degrees/Master/Semester 1/BIO/BIO L02 - Measuring marine diversity.md'

const SESSION = `---
type: session
date: 2026-10-08
kind: queue
structure: hub
topics: ["[[Sponges]]", "[[Cilia and flagella]]", "[[Coral reefs]]"]
started: "2026-10-08T17:50"
status: running
status_line: "Review · hub: Sponges · card 1 of 3"
current: "[[Sponges]]"
now_at: "2026-10-08T17:55:00"
---
# Queue

_queue session · 2026-10-08_ · hub

## Cards

- [[Sponges]]

## Now

> [!question] Card 1 of 3 · Sponges
> Why can **sponges** live without true tissues?

> [!note]- Core truths
> - filter feeders

## Board

## Your answer

%% type or paste here, then say "see canvas" %%

## Log

## Scores

| Card | Score | Next review |
|---|---|---|

## Summary
`

const SCORED = SESSION.replace('|---|---|---|\n', '|---|---|---|\n| [[Sponges]] | 11 | 2026-10-13 |\n')

const CARD = `---
review_last_score: 8
---
**In one line:** sponges
`

const DIGEST = `---
type: session
kind: digest
lectures: ["[[BIO L02 - Measuring marine diversity]]"]
topics: []
started: "2026-10-08T17:50"
status: running
---
# Digest

## Log
`

const NOTE = `---
type: lecture
digest_parts: 1
---
# L02

## Summary

### Part 1 · 2026-10-07

text

## Notes

one two three four five six
%% digest 2026-10-07 · part 1 %%
seven eight

## Key terms
`

describe('parse', () => {
  test('reads tutor.py commands', () => {
    expect(kvtCommand(`python3 _meta/scripts/tutor.py review "Sponges" 11 --session "${LOG}"`)).toEqual({
      script: 'tutor',
      sub: 'review',
      args: ['Sponges', '11', '--session', LOG],
    })
    expect(kvtCommand('ls -la')).toBe(null)
  })

  test('reads a session log', () => {
    const log = sessionLog(SCORED)
    expect(log.cards).toEqual(['Sponges', 'Cilia and flagella', 'Coral reefs'])
    expect(log.current).toBe('Sponges')
    expect(log.question).toBe('Why can sponges live without true tissues?')
    expect(log.scores).toEqual({ Sponges: 11 })
    expect(log.isRunning).toBe(true)
  })

  test('measures digest progress', () => {
    const p = digestProgress(NOTE)
    expect(p.left).toBe(2)
    expect(p.parts).toBe(1)
    expect(Math.round(p.done * 100)).toBe(75)
  })

  test('names tool rows', () => {
    expect(toolLine('Bash', { command: `python3 _meta/scripts/tutor.py canvas "${LOG}" now --file _meta/tmp/log.md` })).toBe('put the question on the canvas')
    expect(toolLine('Read', { file_path: 'Topics/Sponges.md' })).toBe('read the card Sponges')
    expect(toolLine('Bash', { command: 'git status' })).toBe(null)
    expect(groupLine([
      { tool: 'Read', input: { file_path: 'Topics/Sponges.md' } },
      { tool: 'Read', input: { file_path: 'Topics/Cilia.md' } },
      { tool: 'Read', input: { file_path: 'Topics/MPA.md' } },
    ])).toBe('read the cards Sponges, Cilia +1')
  })
})

export const toasts: string[] = []

function vault(on: On, files: Record<string, string>) {
  const find = (p: string) => Object.keys(files).find(k => p === k || p.endsWith('/' + k))
  on('fs.exists', async ($, e) => ({ value: !!find(e.path) || e.path.endsWith('_meta/scripts/tutor.py') }))
  on('fs.read', async ($, e) => {
    const k = find(e.path)
    if (k) return { value: files[k]! }
    throw new Error(`ENOENT: ${e.path}`)
  })
  on('session.cwd', async () => ({ value: '/Users/student/Knowledge vault' }))
  on('clock.now', async () => ({ value: Date.parse('2026-10-08T18:04') }))
  on('session.start', async ($, e) => e)
  on('ui.toast', async ($, e) => { toasts.push(String((e as { text?: string }).text)); return { value: undefined } })
  on('ui.render', async ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine-drawn</Text> })
  on('store.set', async () => ({ value: undefined }))
  on('store.get', async () => ({ value: undefined }))
}

const BAND = (isWorking = false) => ({
  plugin: 'kv-terminal',
  component: 'AbovePrompt' as const,
  props: {
    hasSurvey: false,
    isWorking,
    maxRows: 12,
    bodyColumns: 60,
    scroll: { offset: 0, bodyRows: 12, contentRows: 12 },
    view: {},
  },
})

test('review: the leader shows the card, the question, the meter and the keys', async ($, on) => {
  const files: Record<string, string> = { [LOG]: SESSION, 'Topics/Sponges.md': CARD }
  vault(on, files)
  let stdout = `${LOG}\n`
  on('tool.call', async () => ({ result: { stdout, stderr: '', interrupted: false } }))
  const sent: string[] = []
  on('prompt.submit', async ($, e) => {
    sent.push(e.text)
    return { text: e.text }
  })

  await $.session.start({ cwd: '/Users/student/Knowledge vault', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'python3 _meta/scripts/tutor.py start queue "Queue" --structure hub --cards "Sponges|Cilia and flagella|Coral reefs"' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND(), surface } as never)
    expect(await ui.find(surface === 'terminal' ? { type: 'Link', text: 'Sponges' } : { text: /Sponges/ })).toBeDefined()
    expect(await ui.find({ text: /sponges live without true tissues/ })).toBeDefined()
    expect(await ui.find({ text: /last time 8\/15/ })).toBeDefined()
    expect(await ui.find({ text: /card 1 of 3/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'file' })).toBeDefined()
    await ui.unmount()
  }

  // a score lands: the meter turns to it
  files[LOG] = SCORED
  stdout = 'Sponges: 11/15 → next review 2026-10-13'
  await $.tool.call({ tool: 'Bash', command: `python3 _meta/scripts/tutor.py review "Sponges" 11 --session "${LOG}" --conf sure` })
  const ui = await $.ui.mount({ ...BAND(), surface: 'terminal' } as never)
  expect(await ui.find({ text: /11\/15 \(was 8\)/ })).toBeDefined()
  expect(await ui.find({ text: /felt sure/ })).toBeDefined()

  expect(toasts).toContain('Sponges: 11/15 · solid.')
  // one key: answered in the file
  await ui.press({ key: 'file' })
  expect(sent).toEqual(['see canvas'])
  await ui.unmount()

  // while the tutor works, no keys
  const busy = await $.ui.mount({ ...BAND(true), surface: 'terminal' } as never)
  expect(await busy.find({ type: 'Button', key: 'file' })).toBe(undefined)
  await busy.unmount()
})

test('digest: the leader shows how much of the lecture is digested', async ($, on) => {
  const DLOG = 'Sessions/2026-10-08 Digest.md'
  const files: Record<string, string> = { [DLOG]: DIGEST, [LECTURE]: NOTE }
  vault(on, files)
  let stdout = `${DLOG}\n`
  on('tool.call', async () => ({ result: { stdout, stderr: '', interrupted: false } }))
  on('prompt.submit', async ($, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/Users/student/Knowledge vault', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'python3 _meta/scripts/tutor.py start digest "Digest" --lectures "BIO L02 - Measuring marine diversity"' })
  stdout = `# BIO L02 - Measuring marine diversity\npath: ${LECTURE}\n`
  await $.tool.call({ tool: 'Bash', command: `python3 _meta/scripts/tutor.py digest-show "BIO L02 - Measuring marine diversity"` })

  const ui = await $.ui.mount({ ...BAND(), surface: 'terminal' } as never)
  expect(await ui.find({ type: 'Link', text: 'L02 Measuring marine diversity' })).toBeDefined()
  expect(await ui.find({ text: /75% digested/ })).toBeDefined()
  expect(await ui.find({ text: /~2 words to go/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'done' })).toBeDefined()
  await ui.unmount()
})

test('tool rows: the tutor’s calls become one line, other calls stay', async ($, on) => {
  vault(on, {})
  await $.session.start({ cwd: '/Users/student/Knowledge vault', surface: 'terminal', isInteractive: true })
  const row = (input: unknown) => ({
    plugin: 'kv-terminal',
    surface: 'terminal' as const,
    component: 'ToolUse' as const,
    props: { tool_use_id: 't1', tool: 'Bash', input, isRunning: false, isErrored: false, isInterrupted: false },
  })
  const kvt = await $.ui.mount(row({ command: `python3 _meta/scripts/tutor.py log "${LOG}" --file _meta/tmp/log.md` }) as never)
  expect(await kvt.find({ type: 'Text', text: /wrote to the session log/ })).toBeDefined()
  await kvt.unmount()
})
