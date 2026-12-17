// Pure helpers: read Knut's session logs, lecture notes and tutor.py commands.
// No `$` here, so the tests can exercise them directly.

/** Split a shell command into words, honouring "double" and 'single' quotes. */
export function words(command: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: string | null = null
  let has = false
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      has = true
    } else if (/\s/.test(ch)) {
      if (has || cur) out.push(cur)
      cur = ''
      has = false
    } else {
      cur += ch
    }
  }
  if (has || cur) out.push(cur)
  return out
}

export type Script = { script: string; sub: string; args: string[] }

/** `python3 _meta/scripts/<script>.py <sub> …` → its parts; null for any other command. */
export function knutCommand(command: string): Script | null {
  const w = words(command.trim())
  if (w.length < 2 || !/^python3?$/.test(w[0] ?? '')) return null
  const m = /(?:^|\/)_meta\/scripts\/([\w-]+)\.py$/.exec(w[1] ?? '')
  if (!m) return null
  return { script: m[1] ?? '', sub: w[2] ?? '', args: w.slice(3) }
}

export function opt(args: string[], name: string): string | null {
  const i = args.indexOf(name)
  return i >= 0 && i + 1 < args.length ? args[i + 1] ?? null : null
}

/** The session log a tutor.py call works on, if it names one. */
export function sessionArg(s: Script): string | null {
  const all = [s.sub, ...s.args]
  return all.find(a => /(^|\/)Sessions\/.+\.md$/.test(a)) ?? null
}

export type Front = Record<string, unknown>

export function frontmatter(text: string): { fm: Front; body: string } {
  if (!text.startsWith('---\n')) return { fm: {}, body: text }
  const end = text.indexOf('\n---', 4)
  if (end < 0) return { fm: {}, body: text }
  const fm: Front = {}
  for (const line of text.slice(4, end).split('\n')) {
    const m = /^([\w-]+):\s?(.*)$/.exec(line)
    if (!m) continue
    const raw = (m[2] ?? '').trim()
    let v: unknown = raw
    if (raw === '') v = ''
    else if (/^[[{"]/.test(raw) || /^-?\d+(\.\d+)?$/.test(raw) || raw === 'true' || raw === 'false' || raw === 'null') {
      try {
        v = JSON.parse(raw)
      } catch {
        v = raw
      }
    }
    fm[m[1] ?? ''] = v
  }
  return { fm, body: text.slice(text.indexOf('\n', end + 1) + 1) }
}

/** `[[Card]]`, `[[Card|alias]]` → `Card`. */
export function unlink(s: string): string {
  return s.replace(/^\[\[|\]\]$/g, '').split('|')[0]!.trim()
}

export function str(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v)
}

export function list(v: unknown): string[] {
  return Array.isArray(v) ? v.map(x => unlink(str(x))).filter(Boolean) : []
}

/** The body of `## <heading>` up to the next level-2 heading. */
export function section(body: string, heading: string): string {
  const m = new RegExp(`(^|\\n)## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n`).exec(body)
  if (!m) return ''
  const start = m.index + m[0].length
  const rest = body.slice(start)
  const next = /(^|\n)## (?!#)/.exec(rest)
  return next ? rest.slice(0, next.index) : rest
}

/** Markdown inline noise out: links, bold, italics, callout markers. */
export function plain(s: string): string {
  return s
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)[*_]([^*_]+)[*_]/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The question Knut put on the canvas (`## Now`): its callout title and its text. */
export function question(now: string): { head: string | null; text: string | null } {
  const lines = now.split('\n')
  const i = lines.findIndex(l => /^>\s*\[!question\]/i.test(l))
  if (i < 0) return { head: null, text: null }
  const head = plain(lines[i]!.replace(/^>\s*\[!question\][-+]?\s*/i, '')) || null
  const body: string[] = []
  for (const l of lines.slice(i + 1)) {
    if (!/^>/.test(l) || /^>\s*\[!/.test(l)) break
    body.push(l.replace(/^>\s?/, ''))
  }
  const text = plain(body.join(' ')) || null
  return { head, text }
}

/** Last score per card from the log's Scores table. */
export function scores(body: string): Record<string, number> {
  const out: Record<string, number> = {}
  const re = /^\| \[\[([^\]|]+)(?:\|[^\]]*)?\]\] \| (\d{1,2}) \|/gm
  for (let m = re.exec(body); m; m = re.exec(body)) out[m[1]!.trim()] = Number(m[2])
  return out
}

const MARK = /^%% digest (\d{4}-\d\d-\d\d) · part (\d+) %%$/gm

function count(s: string): number {
  const t = s.replace(/^\*\*Slides:\*\*.*$/gm, '').replace(/^%%.*%%$/gm, '').trim()
  return t ? t.split(/\s+/).length : 0
}

/** How much of a lecture's `## Notes` is digested (before the last `%% digest … %%` marker). */
export function digestProgress(text: string): { done: number; left: number; parts: number } {
  const { fm, body } = frontmatter(text)
  const notes = section(body, 'Notes')
  let last = -1
  MARK.lastIndex = 0
  for (let m = MARK.exec(notes); m; m = MARK.exec(notes)) last = m.index + m[0].length
  const total = count(notes)
  const left = last < 0 ? total : count(notes.slice(last))
  const parts = Number(fm.digest_parts) || 0
  return { done: total ? (total - left) / total : 0, left, parts }
}

/** A session log, as the leader needs it. */
export function sessionLog(text: string) {
  const { fm, body } = frontmatter(text)
  const q = question(section(body, 'Now'))
  return {
    kind: str(fm.kind) || 'session',
    title: (/^# (.+)$/m.exec(body)?.[1] ?? '').trim(),
    isRunning: str(fm.status) !== 'complete',
    started: str(fm.started) || null,
    cards: list(fm.topics),
    lectures: list(fm.lectures),
    current: fm.current ? unlink(str(fm.current)) || null : null,
    statusLine: str(fm.status_line),
    scores: scores(body),
    questionHead: q.head,
    question: q.text,
    scoreAvg: typeof fm.score_avg === 'number' ? fm.score_avg : null,
    minutes: typeof fm.minutes === 'number' ? fm.minutes : null,
  }
}

/** `Course L02 - Measuring marine diversity` → `L02 Measuring marine diversity`. */
export function shortLecture(name: string): string {
  const m = /\b(L\d+)\s*-\s*(.+)$/.exec(name)
  return m ? `${m[1]} ${m[2]}` : name
}

/** A row of dots, `filled` of `width` lit. */
export function dots(filled: number, width: number): [string, string] {
  const n = Math.max(0, Math.min(width, Math.round(filled)))
  return ['●'.repeat(n), '·'.repeat(width - n)]
}

export function scoreColor(points: number): 'success' | 'warning' | 'error' {
  return points >= 10 ? 'success' : points >= 7 ? 'warning' : 'error'
}

/** Knut's one-line reaction to a score; mellow on purpose. */
export function reaction(points: number): string {
  if (points >= 13) return 'that one is yours.'
  if (points >= 10) return 'solid.'
  if (points >= 7) return 'getting there.'
  if (points >= 4) return "it'll come back soon, and so will you."
  return "tomorrow, then. That's how it sticks."
}

/** A friendly one-liner for a tool row Knut made; null leaves the row as it is. */
export function toolLine(tool: string, input: Record<string, unknown>): string | null {
  if (tool === 'Bash') {
    const s = knutCommand(str(input.command))
    if (!s) return null
    const a = s.args
    if (s.script === 'tutor') {
      switch (s.sub) {
        case 'start': return `opened the session log`
        case 'today': return `looked at today's queue`
        case 'card': return `looked up ${a[0] ?? 'a card'}`
        case 'course': return `looked up ${a[0] ?? 'a course'}`
        case 'log': return `wrote to the session log`
        case 'canvas': {
          const what = a[1] ?? ''
          return what === 'now' ? 'put the question on the canvas'
            : what === 'board' ? 'drew on the board'
            : what === 'status' ? `canvas: ${a[2] ?? 'status'}`
            : what === 'answer' ? 'read your answer from the canvas'
            : what === 'park' ? 'parked a tangent'
            : 'tidied the canvas'
        }
        case 'review': return `scored ${a[0] ?? 'a card'}: ${a[1] ?? '?'}/15`
        case 'finish': return 'closed the session'
        case 'interest': return `${a[0] ?? 'card'} → ${a[1] ?? ''}`
        case 'digest-day': return 'looked for lectures to digest'
        case 'digest-show': return `read the notes of ${shortLecture(a[0] ?? 'the lecture')}`
        case 'digest-save': return `saved a summary part to ${shortLecture(a[0] ?? 'the lecture')}`
        case 'digest-check': return `digest check: ${a[1] ?? '?'}/3`
        case 'lecture-finish': return `marked ${shortLecture(a[0] ?? 'the lecture')} finished`
        default: return `tutor ${s.sub}`
      }
    }
    if (s.script === 'note_tool') {
      if (s.sub === 'slides') return `read the slides${a[1] ? ` p. ${a[1]}` : ''}`
      return `note tool: ${s.sub}`
    }
    if (s.script === 'connect') return `linked cards (${s.sub})`
    return null
  }
  const path = str(input.file_path)
  if ((tool === 'Write' || tool === 'Edit') && /(^|\/)_meta\/tmp\//.test(path)) return 'drafted for the log'
  if (tool === 'Read') {
    const m = /(?:^|\/)(Topics|Degrees|Sessions|Projects)\/(?:.*\/)?([^/]+)\.md$/.exec(path)
    if (!m) return null
    const name = m[1] === 'Degrees' ? shortLecture(m[2]!) : m[2]!
    return m[1] === 'Topics' ? `read the card ${name}` : `read ${name}`
  }
  return null
}

/** Several folded calls as one line, when every call is Knut's own. */
export function groupLine(calls: ReadonlyArray<{ tool: string; input: unknown }>): string | null {
  const lines = calls.map(c => toolLine(c.tool, (c.input ?? {}) as Record<string, unknown>))
  if (!lines.length || lines.some(l => l === null)) return null
  const cards = calls
    .map(c => /(?:^|\/)Topics\/([^/]+)\.md$/.exec(str((c.input as Record<string, unknown>)?.file_path))?.[1])
    .filter((x): x is string => !!x)
  if (cards.length === calls.length) {
    const shown = cards.slice(0, 2).join(', ')
    return `read ${cards.length === 1 ? 'the card' : 'the cards'} ${shown}${cards.length > 2 ? ` +${cards.length - 2}` : ''}`
  }
  return lines.length === 1 ? lines[0]! : `${lines[0]} · +${lines.length - 1} more`
}

/** Spinner words while Knut works, picked by what he is doing. */
export const SPINNER = {
  answer: ['Knut reads your answer', 'Knut weighs your answer', 'Knut hums and reads'],
  notes: ['Knut leafs through your notes', 'Knut checks the card', 'Knut finds the lecture'],
  slides: ['Knut checks the slides', 'Knut squints at a slide'],
  question: ['Knut sharpens the next question', 'Knut picks the next question'],
  thinking: ['Knut thinks it over', 'Knut looks out of the window', 'Knut taps his pen'],
} as const

export type Mood = keyof typeof SPINNER

export function obsidianUrl(vault: string, path: string): string {
  return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path.replace(/\.md$/, ''))}`
}

export function elapsed(started: string | null, nowMs: number): number | null {
  if (!started) return null
  const t = Date.parse(started)
  return Number.isNaN(t) ? null : Math.max(0, Math.round((nowMs - t) / 60000))
}

export function duration(ms: number): string {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}
