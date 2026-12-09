import { atom, read, update } from 'claude-code'
import type { Register, SessionPromptCache, SessionRateLimit } from 'claude-code'

import type { Master, Meters } from '../types'

const EMPTY: Meters = { context: null, fiveHour: null, sevenDay: null, cacheExpiresAt: null }

const meters = atom({ plugin: 'master-bar', key: 'meters' } as const, EMPTY)
const now = atom({ plugin: 'master-bar', key: 'now' } as const, 0)
const master = atom({ plugin: 'master-bar', key: 'master' } as const, {
  isBusy: false,
  original: null,
} as Master)

// The one model call this mod makes, on a press of Master prompt.
const REWRITE_MODEL = 'sonnet'
const REWRITE_SYSTEM = [
  'You rewrite a draft prompt for Claude Code, an AI coding agent, into a stronger, more ambitious prompt.',
  'Keep the author\'s intent, facts, file names, and constraints. Never invent requirements that conflict with the draft.',
  'Make it stronger: state the goal and why it matters, the expected deliverable, scope and constraints,',
  'how to verify the result (tests, checks, edge cases), and ask for a short plan before large changes.',
  'Raise the ambition where it helps: ask for the complete, robust solution rather than a minimal patch.',
  'Write in the author\'s voice, second person to the agent. Plain text, no preamble, no quotes around it.',
  'Reply with the rewritten prompt alone.',
].join(' ')

function pct(limits: readonly SessionRateLimit[], kind: string): number | null {
  const hit = limits.find(l => l.kind === kind)

  return hit === undefined ? null : hit.percentUsed
}

function toMeters(
  context: { percent?: number },
  rateLimits: readonly SessionRateLimit[],
  promptCache: SessionPromptCache | undefined,
): Meters {
  return {
    context: context.percent ?? null,
    fiveHour: pct(rateLimits, 'five_hour'),
    sevenDay: pct(rateLimits, 'seven_day'),
    cacheExpiresAt: promptCache?.isWarm && promptCache.expiresAt !== undefined ? promptCache.expiresAt : null,
  }
}

const GLYPHS = ['○', '◔', '◑', '◕', '●']

export function glyph(percent: number): string {
  const step = Math.round((Math.min(100, Math.max(0, percent)) / 100) * 4)

  return GLYPHS[step] ?? '○'
}

function tone(percent: number): 'success' | 'warning' | 'error' {
  return percent >= 85 ? 'error' : percent >= 60 ? 'warning' : 'success'
}

const HEX = { success: '#3fb950', warning: '#d29922', error: '#f85149' } as const

function ringSvg(percent: number): string {
  const r = 7
  const c = 2 * Math.PI * r
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * c

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">` +
    `<circle cx="9" cy="9" r="${r}" fill="none" stroke="#8888" stroke-width="2.5"/>` +
    `<circle cx="9" cy="9" r="${r}" fill="none" stroke="${HEX[tone(percent)]}" stroke-width="2.5" ` +
    `stroke-dasharray="${filled.toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 9 9)" stroke-linecap="round"/>` +
    `</svg>`
  )
}

export function cacheLabel(expiresAt: number | null, at: number): string {
  if (expiresAt === null || expiresAt <= at) {
    return 'cache cold'
  }

  return `cache warm ${Math.max(1, Math.ceil((expiresAt - at) / 60_000))}m`
}

export const register: Register = on => {
  let ticker: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const usage = await $.session.usage()
    await update($, meters, () => toMeters(usage.context, usage.rateLimits, usage.promptCache))
    const t = await $.clock.now()
    await update($, now, () => t)

    // Redraw the cache countdown every 30 seconds. No model call.
    ticker?.cancel()
    ticker = $.clock.every(30_000, () => {
      void $.clock.now().then(at => update($, now, () => at))
    })

    return result
  })

  on('session.measure', async ($, e, next) => {
    await update($, meters, () => toMeters(e.context, e.rateLimits, e.promptCache))
    const t = await $.clock.now()
    await update($, now, () => t)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const m = await read($, meters)
    const at = await read($, now)
    const state = await read($, master)
    const isDesktop = e.surface === 'desktop'
    const { Box, Button, Text } = $.ui.resolve(e)
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : undefined

    const ring = (key: string, label: string, value: number | null) => {
      if (value === null) {
        return (
          <Box key={key} flexDirection="row" gap={1}>
            <Text dimColor>○ {label} –</Text>
          </Box>
        )
      }

      const shown = `${Math.round(value)}%`

      return (
        <Box key={key} flexDirection="row" gap={1} alignItems="center">
          {isDesktop && Svg !== undefined ? (
            <Svg source={ringSvg(value)} alt={`${label} ${shown}`} width={18} height={18} />
          ) : (
            <Text color={tone(value)}>{glyph(value)}</Text>
          )}
          <Text>
            {label} <Text color={tone(value)}>{shown}</Text>
          </Text>
        </Box>
      )
    }

    const cache = cacheLabel(m.cacheExpiresAt, at)
    const isWarm = cache !== 'cache cold'

    const rewrite = async () => {
      const current = await read($, master)

      if (current.isBusy) {
        return
      }

      const { text } = await $.prompt.read()
      const draft = text.trim()

      if (draft === '') {
        $.ui.toast('Type a draft in the prompt box first.')

        return
      }

      await update($, master, s => ({ ...s, isBusy: true }))

      try {
        const reply = await $.model.complete({
          model: REWRITE_MODEL,
          system: REWRITE_SYSTEM,
          prompt: `Rewrite this draft prompt:\n\n<draft>\n${draft}\n</draft>`,
          maxTokens: 2000,
          timeoutMs: 90_000,
        })

        if (!reply.isAnswered || reply.text.trim() === '') {
          $.ui.toast(`Master prompt failed (${reply.isAnswered ? 'empty reply' : reply.reason}). Your draft is unchanged.`)

          return
        }

        // Never overwrite text the person typed while the call ran.
        const after = await $.prompt.read()

        if (after.text !== text) {
          $.ui.toast('Your draft changed while rewriting. Press Master prompt again.')

          return
        }

        const filled = await $.prompt.fill({ text: reply.text.trim(), mode: 'replace' })

        if (filled.isFilled) {
          await update($, master, s => ({ ...s, original: text }))
          $.ui.toast('Master prompt ready. Read it, then send or press Undo.')
        } else {
          $.ui.toast('Could not write to the prompt box right now. Your draft is unchanged.')
        }
      } finally {
        await update($, master, s => ({ ...s, isBusy: false }))
      }
    }

    const undo = async () => {
      const { original } = await read($, master)

      if (original === null) {
        return
      }

      await $.prompt.fill({ text: original, mode: 'replace' })
      await update($, master, s => ({ ...s, original: null }))
    }

    return (
      <Box flexDirection="row" gap={2} alignItems="center" flexWrap="wrap">
        {ring('ctx', 'ctx', m.context)}
        {ring('5h', '5h', m.fiveHour)}
        {ring('7d', '7d', m.sevenDay)}
        <Text key="cache" color={isWarm ? 'success' : 'inactive'}>
          {isWarm ? '●' : '○'} {cache}
        </Text>
        <Button
          key="master"
          label={state.isBusy ? 'Rewriting…' : 'Master prompt'}
          variant="primary"
          onPress={rewrite}
        />
        {state.original !== null && !state.isBusy ? (
          <Button key="undo" label="Undo" onPress={undo} />
        ) : null}
      </Box>
    )
  })
}
