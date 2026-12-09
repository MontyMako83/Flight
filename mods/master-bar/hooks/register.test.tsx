import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'master-bar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 10 },
  },
} as const

const NOW = 1_000_000

const MEASURE = {
  context: { tokens: 84_000, window: 200_000, percent: 42 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 63.5 },
    { kind: 'seven_day', percentUsed: 91 },
  ],
  promptCache: { isWarm: true, expiresAt: NOW + 47 * 60_000, ttl: '1h' as const },
  changed: ['context', 'rateLimits', 'promptCache'],
}

function engine(on: any, draft = { text: 'fix the login bug' }) {
  const box = { text: draft.text }
  const calls: string[] = []
  on('clock.now', () => ({ value: NOW }))
  on('clock.every', () => ({ value: {} }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, ...MEASURE } }))
  on('session.measure', (_: unknown, e: { changed: string[] }) => ({ changed: e.changed }))
  on('prompt.read', () => ({ value: { text: box.text, cursor: box.text.length } }))
  on('prompt.fill', (_: unknown, e: { text: string }) => {
    box.text = e.text

    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('model.complete', (_: unknown, e: { prompt: string }) => {
    calls.push(e.prompt)

    return {
      value: {
        isAnswered: true,
        text: 'Find and fix the root cause of the login bug. Add a regression test.',
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }
  })
  on('ui.toast', () => ({ value: undefined }))

  return { box, calls }
}

test('the bar shows rings, cache minutes and the button on every surface', async ($, on) => {
  const { calls } = engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.measure(MEASURE as any)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface } as any)
    expect((await ui.find({ type: 'Text', text: /42%/ }))?.text).toContain('ctx')
    expect((await ui.find({ type: 'Text', text: /64%/ }))?.text).toContain('5h')
    expect((await ui.find({ type: 'Text', text: /91%/ }))?.text).toContain('7d')
    expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toContain('cache warm 47m')
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
    await ui.unmount()
  }

  // Drawing the bar made no model call.
  expect(calls.length).toBe(0)
})

test('a cold cache reads cold', async ($, on) => {
  engine(on)
  await $.session.measure({ ...MEASURE, promptCache: { isWarm: false, ttl: '1h' } } as any)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as any)
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toContain('cache cold')
  await ui.unmount()
})

test('Master prompt rewrites the draft in the box, and Undo restores it', async ($, on) => {
  const { box, calls } = engine(on)
  await $.session.measure(MEASURE as any)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as any)

  await ui.press({ key: 'master' })
  expect(calls.length).toBe(1)
  expect(calls[0]).toContain('fix the login bug')
  expect(box.text).toBe('Find and fix the root cause of the login bug. Add a regression test.')

  await ui.press({ key: 'undo' })
  expect(box.text).toBe('fix the login bug')
  await ui.unmount()
})

test('an empty draft makes no model call', async ($, on) => {
  const { box, calls } = engine(on, { text: '   ' })
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' } as any)
  await ui.press({ key: 'master' })
  expect(calls.length).toBe(0)
  expect(box.text).toBe('   ')
  await ui.unmount()
})
