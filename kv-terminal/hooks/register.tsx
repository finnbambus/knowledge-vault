// kv-terminal: the tutor's session, drawn calmly in Claude Code's terminal.
//
// - a leader above the prompt: the card being worked on, the pinned question,
//   a dot meter for the card (or, in /digest, how much of the lecture's notes
//   is digested), links to the .md files, and one-key replies;
// - the tutor's own tool calls (tutor.py, card reads, drafts) as single dim lines;
// - spinner words, a turn footer and the odd toast with a bit of the tutor in them.
//
// It reads everything from the session log tutor.py keeps (frontmatter, Now,
// Scores) and from the lecture note, so the skills need no changes. It only
// wakes up in a folder that has _meta/scripts/tutor.py (the vault).

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { KvtLecture, KvtSession } from '../types'
import {
  SPINNER,
  type Mood,
  digestProgress,
  dots,
  duration,
  elapsed,
  groupLine,
  kvtCommand,
  obsidianUrl,
  opt,
  reaction,
  scoreColor,
  sessionArg,
  sessionLog,
  shortLecture,
  str,
  toolLine,
  unlink,
} from './parse'

const sessionAtom = atom({ plugin: 'kv-terminal', key: 'session' } as const, null)
const moodAtom = atom({ plugin: 'kv-terminal', key: 'mood' } as const, 'thinking')

const KIND: Record<string, string> = {
  queue: 'Review',
  review: 'Review',
  'deep-dive': 'Deep dive',
  edge: 'Edge',
  exam: 'Exam',
  learn: 'Learn',
  recap: 'Recap',
  digest: 'Digest',
}

const CONF: Record<string, string> = { unsure: 'unsure', fairly: 'fairly sure', sure: 'sure' }

// ---------------------------------------------------------------- helpers

function confOf(answer: string): string | null {
  const a = answer.toLowerCase()
  if (a.includes('unsure') || a.includes('not sure')) return 'unsure'
  if (a.includes('fairly')) return 'fairly'
  if (a.includes('sure')) return 'sure'
  return null
}

/** Read the session log (and the lecture, in a digest) into the leader's state. */
async function refresh($: EngineInterface, path: string, lecturePath?: string, lectureName?: string) {
  const text = await $.fs.read(path).catch(() => null)
  if (typeof text !== 'string') return
  const log = sessionLog(text)
  const before = await read($, sessionAtom)
  const same = before?.path === path ? before : null

  let current = log.current
  if (!current && log.cards.length && log.kind !== 'digest') {
    current = log.cards.find(c => log.scores[c] === undefined) ?? null
  }

  const prev = { ...(same?.prev ?? {}) }
  if (current && !(current in prev) && log.scores[current] === undefined) {
    const card = await $.fs.read(`Topics/${current}.md`).catch(() => null)
    const m = typeof card === 'string' ? /^review_last_score:\s*(\d+)/m.exec(card) : null
    prev[current] = m ? Number(m[1]) : null
  }

  let lecture: KvtLecture | null = same?.lecture ?? null
  const lp = lecturePath ?? lecture?.path
  if (lp) {
    const note = await $.fs.read(lp).catch(() => null)
    if (typeof note === 'string') {
      const name = lectureName ?? lecture?.name ?? lp.replace(/^.*\//, '').replace(/\.md$/, '')
      lecture = { name, path: lp, ...digestProgress(note) }
    }
  }

  const next: KvtSession = {
    path,
    kind: log.kind,
    title: log.title,
    isRunning: log.isRunning,
    started: log.started,
    cards: log.cards,
    scores: log.scores,
    current,
    statusLine: log.statusLine,
    questionHead: log.questionHead,
    question: log.question,
    prev,
    conf: same?.conf ?? {},
    lecture,
  }
  await update($, sessionAtom, () => next)
  await $.store.set('last', { path, lecture: lecture ? { path: lecture.path, name: lecture.name } : null })
  return { log, session: next }
}

function setMood($: EngineInterface, mood: Mood) {
  return update($, moodAtom, () => mood)
}


// one-key replies
function say($: EngineInterface, text: string) {
  return $.prompt.submit({ text, asUser: true })
}
async function run($: EngineInterface, command: string, fallback: string) {
  try {
    await $.command.run({ command, args: '' })
  } catch {
    await say($, fallback)
  }
}


export const register: Register = on => {
  // Module state: rebuilt on every reload, and nothing here is precious.
  let isVault = false
  let vault = 'Knowledge vault'
  /** the student's name for the greeting, from _meta/kv-config.json (optional) */
  let student = ''
  let turns = 0
  /** tool_use_ids whose rows are drawn as one line, so their result rows are hidden */
  const folded = new Set<string>()
  /** turn footers keep what they said when first drawn */
  const footers = new Map<string, string>()

  on('session.start', async ($, e, next) => {
    isVault = await $.fs.exists('_meta/scripts/tutor.py').catch(() => false)
    if (isVault) {
      const cwd = await $.session.cwd()
      vault = cwd.replace(/[\\/]+$/, '').replace(/^.*[\\/]/, '') || vault
      const cfg = await $.fs.read('_meta/kv-config.json').catch(() => null)
      try { student = cfg ? String(JSON.parse(cfg).name || '') : '' } catch { student = '' }
      // After a reload or restart: pick the running session back up.
      if (!(await read($, sessionAtom))) {
        const last = (await $.store.get('last')) as { path?: string; lecture?: { path: string; name: string } | null } | undefined
        if (last?.path) {
          const r = await refresh($, last.path, last.lecture?.path, last.lecture?.name)
          // only a session still running and started in the last 6 hours, never yesterday's leftover
          const age = r ? elapsed(r.session.started, await $.clock.now()) : null
          if (r && (!r.session.isRunning || age == null || age > 360)) await update($, sessionAtom, () => null)
        }
      }
    }
    return next(e)
  })

  // ---------------------------------------------------------------- following the session

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!isVault) return next(e)
    const s = kvtCommand(e.command)
    if (!s) return next(e)
    if (s.script === 'note_tool' && s.sub === 'slides') await setMood($, 'slides')
    if (s.script !== 'tutor') return next(e)

    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError) return ran
    const out = str((ran.result as { stdout?: string } | undefined)?.stdout)
    const a = s.args
    const known = (await read($, sessionAtom))?.path

    try {
      if (s.sub === 'start') {
        const path = out.trim().split('\n').pop()?.trim()
        if (path) {
          await update($, sessionAtom, () => null)
          const r = await refresh($, path)
          if (r) $.ui.toast(`Moin${student ? ', ' + student : ''}. ${r.session.kind === 'digest' ? 'Let’s digest.' : 'Let’s see what stuck.'}`)
        }
        return ran
      }

      const path = sessionArg(s) ?? opt(a, '--session') ?? known
      if (!path) return ran

      if (s.sub === 'digest-show') {
        const lp = /^path:\s*(.+)$/m.exec(out)?.[1]?.trim()
        await refresh($, path, lp, a[0] ? unlink(a[0]) : undefined)
        await setMood($, 'question')
      } else if (s.sub === 'digest-save') {
        const r = await refresh($, path)
        const l = r?.session.lecture
        if (l) $.ui.toast(`Part ${l.parts} saved · ${Math.round(l.done * 100)}% of ${shortLecture(l.name)} digested`)
      } else if (s.sub === 'digest-check') {
        await refresh($, path)
        const right = Number(a[1])
        $.ui.toast(`Digest check ${right}/3 · ${right >= 3 ? 'clean sweep.' : right === 2 ? 'nearly.' : 'those cards will come back early.'}`)
      } else if (s.sub === 'review') {
        const r = await refresh($, path)
        const card = unlink(a[0] ?? '')
        const points = Number(a[1])
        const conf = opt(a, '--conf')
        if (r && conf && CONF[conf]) {
          await update($, sessionAtom, v => (v ? { ...v, conf: { ...v.conf, [card]: conf } } : v))
        }
        if (!Number.isNaN(points)) $.ui.toast(`${card}: ${points}/15 · ${reaction(points)}`)
      } else if (s.sub === 'finish') {
        const r = await refresh($, path)
        if (r) {
          const n = Object.keys(r.log.scores).length
          const bits = [
            r.log.kind === 'digest' ? 'Digest done' : `Session done · ${n} card${n === 1 ? '' : 's'}`,
            r.log.scoreAvg != null ? `⌀ ${r.log.scoreAvg}` : null,
            r.log.minutes != null ? `${r.log.minutes} min` : null,
          ].filter(Boolean)
          $.ui.toast(`${bits.join(' · ')}. Tschüss!`, { timeoutMs: 8000 })
        }
        await update($, sessionAtom, () => null)
      } else {
        await refresh($, path)
        if (s.sub === 'canvas' && a[1] === 'now') await setMood($, 'answer')
      }
    } catch {
      // the leader is a nicety: never get in the way of the tool call
    }
    return ran
  })

  on('tool.call', { tool: ['Read', 'Grep', 'Glob'] }, async ($, e, next) => {
    if (isVault && (await read($, sessionAtom))) await setMood($, 'notes')
    return next(e)
  })

  // Confidence: the tutor asks it with AskUserQuestion (already one key there); keep the pick.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const ran = await next(e)
    if (!isVault || ran.deny !== undefined || ran.isError) return ran
    try {
      const qs = e.questions ?? []
      const answers = ((ran.result as { answers?: Record<string, string> } | undefined)?.answers ?? {}) as Record<string, string>
      const q = qs.find(x => /confidence|how sure/i.test(`${x.header} ${x.question}`))
      const pick = q ? confOf(str(answers[q.question])) : null
      if (pick) {
        await update($, sessionAtom, v => (v && v.current ? { ...v, conf: { ...v.conf, [v.current]: pick } } : v))
      }
    } catch {
      // keep going
    }
    return ran
  })

  on('prompt.submit', async ($, e, next) => {
    if (isVault && (await read($, sessionAtom))) {
      turns += 1
      await setMood($, 'answer')
    }
    return next(e)
  })

  // ---------------------------------------------------------------- drawing

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!isVault || e.props.hasSurvey || e.props.view.agentId) return next(e)
    const s = await read($, sessionAtom)
    if (!s || !s.isRunning) return next(e)

    const { Box, Text, Link, Button } = $.ui.resolve(e)
    const cols = Math.max(24, e.props.bodyColumns)
    const isDigest = s.kind === 'digest'
    const mins = elapsed(s.started, await $.clock.now())
    const idx = s.current ? s.cards.indexOf(s.current) : -1

    const head = [
      KIND[s.kind] ?? s.kind,
      isDigest && s.lecture ? `part ${s.lecture.parts + 1}` : null,
      !isDigest && idx >= 0 ? `card ${idx + 1} of ${s.cards.length}` : null,
      mins != null ? `${mins} min` : null,
    ].filter(Boolean).join(' · ')

    const log = <Link key="log" href={obsidianUrl(vault, s.path)} label="session log" />

    const rows = [
      <Text key="head" wrap="truncate-end">
        <Text color="claude" bold>Tutor</Text>
        <Text dimColor>{` › ${head}`}</Text>
      </Text>,
    ]

    if (isDigest) {
      const l = s.lecture
      rows.push(
        <Text key="what" wrap="truncate-end">
          {l ? <Link href={obsidianUrl(vault, l.path)} label={shortLecture(l.name)} /> : <Text dimColor>choosing a lecture</Text>}
          <Text dimColor>{'  ·  '}</Text>
          {log}
        </Text>,
      )
      if (l) {
        const width = Math.min(20, cols - 26)
        const [lit, unlit] = dots(l.done * width, width)
        rows.push(
          <Text key="meter" wrap="truncate-end">
            <Text color={l.done >= 1 ? 'success' : 'claude'}>{lit}</Text>
            <Text dimColor>{unlit}</Text>
            <Text>{`  ${Math.round(l.done * 100)}% digested`}</Text>
            <Text dimColor>{l.left > 0 ? ` · ~${l.left} words to go` : ' · all caught up'}</Text>
          </Text>,
        )
      }
    } else {
      const card = s.current
      rows.push(
        <Text key="what" wrap="truncate-end">
          {card ? <Link href={obsidianUrl(vault, `Topics/${card}.md`)} label={card} /> : <Text dimColor>{s.statusLine || 'warming up'}</Text>}
          <Text dimColor>{'  ·  '}</Text>
          {log}
        </Text>,
      )
      if (s.question) {
        const max = cols * 2 - 6
        const q = s.question.length > max ? `${s.question.slice(0, max - 1)}…` : s.question
        rows.push(
          <Text key="q" wrap="wrap">
            <Text color="claude">{'? '}</Text>
            <Text italic>{q}</Text>
          </Text>,
        )
      }
      if (card) {
        const score = s.scores[card]
        const prev = s.prev[card] ?? null
        const conf = s.conf[card]
        const width = cols >= 44 ? 15 : 10
        const value = score ?? prev ?? 0
        const [lit, unlit] = dots((value / 15) * width, width)
        const label = score !== undefined
          ? `${score}/15${prev != null ? ` (was ${prev})` : ''}`
          : prev != null ? `last time ${prev}/15` : 'new card'
        rows.push(
          <Text key="meter" wrap="truncate-end">
            <Text color={score !== undefined ? scoreColor(score) : 'subtle'}>{lit}</Text>
            <Text dimColor>{unlit}</Text>
            <Text>{`  ${label}`}</Text>
            {conf ? <Text dimColor>{` · felt ${CONF[conf] ?? conf}`}</Text> : <Text>{''}</Text>}
          </Text>,
        )
      }
      if (s.cards.length > 1) {
        rows.push(
          <Text key="strip" wrap="truncate-end">
            {s.cards.map(c => {
              const sc = s.scores[c]
              return c === card && sc === undefined
                ? <Text key={c} color="claude">{'◉ '}</Text>
                : sc !== undefined
                  ? <Text key={c} color={scoreColor(sc)}>{'● '}</Text>
                  : <Text key={c} dimColor>{'○ '}</Text>
            })}
            <Text dimColor>{`${Object.keys(s.scores).length}/${s.cards.length} scored`}</Text>
          </Text>,
        )
      }
    }

    if (!e.props.isWorking) {
      const keys = isDigest
        ? [
            <Button key="hint" label="hint" hotkey="1" plain onPress={() => run($, 'hint', 'Hint, please.')} />,
            <Button key="skip" label="skip this point" hotkey="2" plain onPress={() => say($, 'skip')} />,
            <Button key="file" label="answered in file" hotkey="3" plain onPress={() => say($, 'see canvas')} />,
            <Button key="done" label="done" hotkey="4" plain onPress={() => say($, "done, that's my summary")} />,
          ]
        : [
            <Button key="hint" label="hint" hotkey="1" plain onPress={() => run($, 'hint', 'Hint, please.')} />,
            <Button key="dunno" label="don't know" hotkey="2" plain onPress={() => say($, "I don't know.")} />,
            <Button key="file" label="answered in file" hotkey="3" plain onPress={() => say($, 'see canvas')} />,
          ]
      rows.push(
        <Box key="keys" flexDirection="row" columnGap={2} flexWrap="wrap">
          {keys}
        </Box>,
      )
    }

    return <Box flexDirection="column">{rows}</Box>
  })

  // the tutor's own tool calls: one dim line each, the result hidden (ctrl+o still shows all).
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!isVault || e.props.isErrored || e.props.isInterrupted) return next(e)
    const line = toolLine(e.props.tool, (e.props.input ?? {}) as Record<string, unknown>)
    if (!line) return next(e)
    folded.add(e.props.tool_use_id)
    const { Text } = $.ui.resolve(e)
    return (
      <Text dimColor wrap="truncate-end">
        {`  · ${line}${e.props.isRunning ? '…' : ''}`}
      </Text>
    )
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if (!isVault || e.props.isErrored || !folded.has(e.props.tool_use_id)) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (!isVault || e.props.isExpanded) return next(e)
    const line = groupLine(e.props.calls)
    if (!line) return next(e)
    const { Text } = $.ui.resolve(e)
    return (
      <Text dimColor wrap="truncate-end">
        {`  · ${line}${e.props.isActive ? '…' : ''}`}
      </Text>
    )
  })

  // ---------------------------------------------------------------- personality

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    if (!isVault) return next(e)
    const s = await read($, sessionAtom)
    if (!s?.isRunning) return next(e)
    const m = (await read($, moodAtom)) as Mood
    const words = SPINNER[m in SPINNER ? m : 'thinking']
    return next({ ...e, props: { ...e.props, word: words[turns % words.length] ?? e.props.word } })
  })

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (!isVault) return next(e)
    const s = await read($, sessionAtom)
    if (!s?.isRunning) return next(e)
    const { Text } = $.ui.resolve(e)
    const seen = footers.get(e.requestId)
    if (seen) return <Text dimColor>{seen}</Text>
    const idx = s.current ? s.cards.indexOf(s.current) : -1
    const bits = [
      duration(e.props.durationMs),
      s.kind === 'digest' && s.lecture ? `${Math.round(s.lecture.done * 100)}% digested` : null,
      idx >= 0 ? `card ${idx + 1} of ${s.cards.length}` : null,
    ].filter(Boolean)
    const line = `✻ Tutor · ${bits.join(' · ')}`
    footers.set(e.requestId, line)
    return <Text dimColor>{line}</Text>
  })
}
