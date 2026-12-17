/** The lecture a digest session is working through, and how much of its notes is summarised. */
export type KnutLecture = {
  name: string
  path: string
  /** 0–1: share of the Notes section's words that sit before the last digest marker */
  done: number
  /** words still to digest */
  left: number
  parts: number
}

/** What the leader draws: read from the session log, which tutor.py keeps current. */
export type KnutSession = {
  path: string
  kind: string
  title: string
  isRunning: boolean
  started: string | null
  cards: string[]
  scores: Record<string, number>
  current: string | null
  statusLine: string
  questionHead: string | null
  question: string | null
  /** the card's score before this session (review_last_score), null when never reviewed */
  prev: Record<string, number | null>
  /** confidence picked per card: unsure | fairly | sure */
  conf: Record<string, string>
  lecture: KnutLecture | null
}

declare module 'claude-code' {
  interface PluginState {
    'knut-terminal': {
      session: KnutSession | null
      mood: string
    }
  }
}
