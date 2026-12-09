export type Meters = {
  /** Context window fill, 0 to 100; null before the first reading. */
  context: number | null
  /** 5-hour usage limit used, 0 to 100; null when not reported. */
  fiveHour: number | null
  /** 7-day usage limit used, 0 to 100; null when not reported. */
  sevenDay: number | null
  /** When the prompt cache expires, in $.clock.now() ms; null when nothing is cached. */
  cacheExpiresAt: number | null
}

export type Master = {
  /** True while the rewrite call runs. */
  isBusy: boolean
  /** The draft before the last rewrite, for Undo; null when there is nothing to undo. */
  original: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'master-bar': { meters: Meters; now: number; master: Master }
  }
}
