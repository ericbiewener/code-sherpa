import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  _electron,
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test'

import { agentNames, type Harness } from '../../src/shared/types'

let app: ElectronApplication
let page: Page
let directory: string
let env: Record<string, string>
const pageErrors: string[] = []
const overviewTitle = 'Update the default configuration'

async function launch(feature = 'Settings') {
  app = await _electron.launch({ args: [resolve('out/main/index.js')], env })
  page = await app.firstWindow()
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await expect(page.getByRole('heading', { name: 'PR Walkthrough' })).toBeVisible()
  if (feature === 'Settings') await openSettings()
  await expectBackgroundWindow()
}

async function expectBackgroundWindow() {
  if (env.SHERPA_E2E_BACKGROUND !== '1') return
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map((window) => ({
        visible: window.isVisible(),
        focused: window.isFocused(),
        focusable: window.isFocusable(),
      })),
    ),
  ).toEqual([{ visible: false, focused: false, focusable: false }])
}

async function openSettings() {
  await page.getByRole('button', { name: 'Open settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
}

async function closeSettings() {
  await page.getByRole('button', { name: 'Close settings', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open settings', exact: true })).toBeVisible()
}

test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'sherpa-e2e-'))
  const bin = join(directory, 'bin')
  await mkdir(bin)
  const fixture = resolve('tests/fixtures/agent.mjs')
  await chmod(fixture, 0o755)
  for (const name of ['codex', 'claude', 'pi', 'my-agent']) await symlink(fixture, join(bin, name))
  const shell = join(directory, 'test-shell')
  await writeFile(shell, '#!/bin/sh\nexec /usr/bin/env -0\n', { mode: 0o755 })
  env = {
    ...(process.env as Record<string, string>),
    PATH: `${bin}:${process.env.PATH}`,
    SHELL: shell,
    SHERPA_E2E_BACKGROUND: process.env.SHERPA_E2E_BACKGROUND ?? '1',
    SHERPA_DATA_DIR: join(directory, 'data'),
    SHERPA_CONFIG_FILE: join(directory, 'config.json'),
    SHERPA_FIXTURE_ARGV: join(directory, 'argv.json'),
    SHERPA_FIXTURE_ENV: join(directory, 'env.json'),
    SHERPA_FIXTURE_TRACE: join(directory, 'trace.jsonl'),
    SHERPA_FIXTURE_COMPLETE: join(directory, 'complete'),
  }
  const origin = join(directory, 'fixture-repo')
  env.SHERPA_FIXTURE_ORIGIN = origin
  await mkdir(origin)
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@localhost',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd: origin, stdio: 'pipe' },
    )
  git('init', '-b', 'main')
  await writeFile(join(origin, 'config.ts'), 'const fallback = 0\n')
  await writeFile(join(origin, 'usage.ts'), 'useConfig()\n')
  git('add', '.')
  git('commit', '-m', 'Base')
  git('switch', '-c', 'feature')
  await writeFile(join(origin, 'config.ts'), 'const fallback = 1\n')
  git('commit', '-am', 'Update config')
  for (const n of [42, 43, 5]) git('update-ref', 'refs/pull/' + n + '/head', 'HEAD')
  await symlink(resolve('tests/fixtures/gh.mjs'), join(bin, 'gh'))
  await writeFile(
    env.SHERPA_CONFIG_FILE,
    JSON.stringify({
      version: 2,
      defaultProfileId: 'codex',
      profiles: ['codex', 'claude', 'pi'].map((harness) => ({
        id: harness,
        name: harness,
        options: {},
        harness,
      })),
    }),
  )
  pageErrors.length = 0
  await launch()
})

test.afterEach(async () => {
  try {
    await expectBackgroundWindow()
  } finally {
    await app?.close()
    await rm(directory, { recursive: true, force: true })
  }
  expect(pageErrors).toEqual([])
})

function combo(label: string) {
  return page.getByRole('combobox', { name: label, exact: true })
}

async function choose(label: string, option: string) {
  await combo(label).click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(page.getByRole('listbox')).toBeHidden()
}

async function createWalkthrough(name: string, pr = 42) {
  const profile = (await getState()).profiles.find((profile) => profile.name === name)
  if (!profile) throw new Error(`Unknown integration: ${name}`)
  await closeSettings()
  const back = page.getByRole('button', { name: 'Walkthroughs', exact: true })
  if (await back.isVisible()) await back.click()
  await page
    .getByLabel('PR URL', { exact: true })
    .fill(`https://github.com/example/project/pull/${pr}`)
  await choose('Agent settings', `${name} · ${agentNames[profile.harness]}`)
  await page.getByRole('button', { name: 'Start walkthrough', exact: true }).click()
  await expect(page.getByRole('heading', { name: overviewTitle })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
}

async function addIntegration(harness: Harness, name = '', executable = '') {
  await page.getByRole('button', { name: 'Add integration' }).click()
  await choose('Integration', agentNames[harness])
  await page.getByLabel('Name', { exact: true }).fill(name)
  if (executable) {
    await page.getByText('Executable location', { exact: true }).click()
    await page.getByLabel('Executable path').fill(executable)
  }
  await page.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(combo('Integration')).toHaveCount(0)
}

async function getState() {
  return page.evaluate(() => {
    if (!window.sherpa) throw new Error('Desktop API is unavailable')
    return window.sherpa.getState()
  })
}

async function send(text: string) {
  await page.getByLabel('Message your agent').fill(text)
  await page.getByRole('button', { name: 'Send message', exact: true }).click()
}

test('built-in and custom themes apply to the app, persist across restarts, and color walkthrough code', async () => {
  const theme = combo('Color theme')
  await theme.click()
  await expect(
    page.getByRole('group', { name: 'Built-in dark themes' }).getByRole('option'),
  ).toHaveCount(6)
  await expect(
    page.getByRole('group', { name: 'Built-in light themes' }).getByRole('option'),
  ).toHaveCount(5)
  await page.keyboard.press('Escape')
  await expect(theme).toHaveText('GitHub Dark Default')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(1, 4, 9)')

  await choose('Color theme', 'GitHub Light Default')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await page.getByRole('button', { name: 'New theme' }).click()
  await page.getByLabel('Theme name').fill('Field notes')
  await page.getByLabel('Background', { exact: true }).fill('#f0eee0')
  const preview = page.getByRole('figure', { name: 'Theme preview' })
  await expect(preview).toHaveCSS('background-color', 'rgb(240, 238, 224)')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 248, 250)')
  await page.getByText('Syntax highlighting', { exact: true }).click()
  const keywords = page.getByLabel('Keywords', { exact: true })
  await keywords.fill('#invalid')
  await page.getByRole('button', { name: 'Syntax highlighting' }).click()
  await page.getByRole('button', { name: 'Save and apply' }).click()
  await expect(keywords).toBeFocused()
  await keywords.fill('#763940')
  await page.getByRole('button', { name: 'Save and apply' }).click()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(240, 238, 224)')
  await app.close()
  await launch()
  await expect(combo('Color theme')).toHaveText('Field notes')
  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getBackgroundColor().toLowerCase(),
    ),
  ).toBe('#f0eee0')

  await createWalkthrough('codex')
  await page.getByRole('button', { name: 'Begin walkthrough', exact: true }).first().click()
  const keyword = page.locator('.code-line.add .syntax-token').first()
  await expect(keyword).toHaveCSS('color', 'rgb(118, 57, 64)')
  await openSettings()
  await choose('Color theme', 'Dracula')
  await closeSettings()
  await expect(keyword).toHaveCSS('color', 'rgb(255, 121, 198)')

  await openSettings()
  await choose('Color theme', 'Field notes')
  await page.getByRole('button', { name: 'Edit theme' }).click()
  await page.getByLabel('Theme name').fill('Discarded')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(combo('Color theme')).toHaveText('Field notes')
  await page.getByRole('button', { name: 'Edit theme' }).click()
  await page.getByLabel('Theme name').fill('Revised')
  await page.getByRole('button', { name: 'Save and apply' }).click()
  await expect(combo('Color theme')).toHaveText('Revised')
  await page.getByRole('button', { name: 'Edit theme' }).click()
  await page.getByRole('button', { name: 'Delete theme', exact: true }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Delete theme' })
  await expect(dialog).toHaveCSS('background-color', 'rgb(240, 238, 224)')
  await expect(dialog.getByRole('button', { name: 'Keep theme' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Delete theme', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await dialog.getByRole('button', { name: 'Confirm delete' }).click()
  await expect(combo('Color theme')).toHaveText('GitHub Light Default')
  await combo('Color theme').click()
  await expect(page.getByRole('option')).toHaveCount(11)
})

test('previews a VS Code import and saves an editable theme independent of the file', async () => {
  const select = combo('Color theme')
  const importButton = page.getByRole('button', { name: 'Import VS Code theme' })
  const tip = page.getByRole('tooltip')
  const arrow = tip.locator('.rt-TooltipArrow')
  async function expectTooltipColors(background: string, text: string) {
    await importButton.hover()
    await expect(tip).toHaveCSS('background-color', background)
    await expect(tip.locator('.rt-TooltipText')).toHaveCSS('color', text)
    await expect(arrow).toHaveCSS('fill', background)
  }
  await expectTooltipColors('rgb(1, 4, 9)', 'rgb(230, 237, 243)')
  await expect(arrow).toBeVisible()
  await expect(async () => {
    const buttonBox = await importButton.boundingBox()
    const tipBox = await tip.boundingBox()
    const arrowBox = await arrow.boundingBox()
    if (!buttonBox || !tipBox || !arrowBox)
      throw new Error('Expected visible import button, tooltip, and arrow')
    expect(arrowBox.y - (buttonBox.y + buttonBox.height)).toBeCloseTo(4, 0)
    expect(arrowBox.x + arrowBox.width / 2).toBeCloseTo(buttonBox.x + buttonBox.width / 2, 0)
    expect(arrowBox.y + arrowBox.height).toBeCloseTo(tipBox.y, 0)
    expect(tipBox.x + tipBox.width).toBeCloseTo(buttonBox.x + buttonBox.width, 0)
  }).toPass()
  await expect(tip).toHaveText(
    'To import your current VS Code setup, run Developer: Generate Color Theme From Current Settings in its Command Palette and save the JSON.',
  )
  await page.mouse.move(40, 260, { steps: 12 })
  await expect(tip).toBeHidden()
  await page.getByRole('button', { name: 'New theme', exact: true }).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(importButton).toBeFocused()
  await expect(tip).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tip).toBeHidden()
  const file = join(directory, 'Coast.jsonc')
  async function pick(paths: string[]) {
    await app.evaluate(({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ canceled: !filePaths.length, filePaths })
    }, paths)
    await importButton.click()
  }
  await pick([])
  await expect(select).toBeEnabled()
  await expect(page.getByLabel('Theme name')).toHaveCount(0)
  await writeFile(file, '{}')
  await pick([file])
  await expect(page.getByRole('alert')).toContainText('no colors')
  await expect(select).toHaveText('GitHub Dark Default')

  await writeFile(
    file,
    JSON.stringify({
      colors: { 'editor.background': '#f5f9ff', 'editor.foreground': '#123' },
      tokenColors: [{ scope: 'comment', settings: { foreground: '#528' } }],
    }),
  )
  await pick([file])
  await expect(page.getByLabel('Theme name')).toHaveValue('Coast')
  await expect(page.getByRole('figure', { name: 'Theme preview' })).toHaveCSS(
    'background-color',
    'rgb(245, 249, 255)',
  )
  await expect(select).toHaveText('GitHub Dark Default')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await select.click()
  await expect(page.getByRole('group', { name: 'My themes' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pick([file])
  await page.getByLabel('Theme name').fill('Coastal review')
  await page.getByRole('button', { name: 'Save and apply' }).click()
  await expect(select).toHaveText('Coastal review')
  await expectTooltipColors('rgb(245, 249, 255)', 'rgb(17, 34, 51)')
  await rm(file)
  await app.close()
  await launch()
  await expect(combo('Color theme')).toHaveText('Coastal review')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await page.getByRole('button', { name: 'Edit theme' }).click()
  await page.getByText('Syntax highlighting', { exact: true }).click()
  await expect(page.getByLabel('Comments', { exact: true })).toHaveValue('#552288')
})

async function hoverIndexMarker(marker: Locator) {
  await page.mouse.move(0, 0)
  await expect(marker.locator('span')).toBeHidden()
  const measure = () =>
    marker.evaluate((button) => {
      const rect = button.getBoundingClientRect()
      return { center: rect.top + rect.height / 2, height: rect.height }
    })
  const before = await measure()
  await marker.hover()
  await expect(marker.locator('span')).toBeVisible()
  const after = await measure()
  expect(after.height).toBeGreaterThan(before.height + 8)
  expect(Math.abs(after.center - before.center)).toBeLessThanOrEqual(1)
  expect(await marker.evaluate((button) => button.matches(':hover'))).toBe(true)
}

async function expectNativeResume(command: string, resumeId: string | undefined, count: number) {
  expect(resumeId).toBeTruthy()
  if (command === 'codex') {
    const trace = (await readFile(env.SHERPA_FIXTURE_TRACE, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(trace.filter((record) => record.method === 'thread/resume')).toHaveLength(count)
    if (count)
      expect(trace).toContainEqual(
        expect.objectContaining({
          method: 'thread/resume',
          params: expect.objectContaining({ threadId: resumeId }),
        }),
      )
  } else if (command === 'claude' || count > 0) {
    const argv: string[] = JSON.parse(await readFile(env.SHERPA_FIXTURE_ARGV, 'utf8'))
    const flag = command === 'claude' ? '--resume' : '--session'
    const value =
      argv.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1) ??
      (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
    expect(value).toBe(resumeId)
  }
}

for (const [command, name] of [
  ['codex', 'Codex'],
  ['claude', 'Claude Code'],
  ['pi', 'Pi'],
]) {
  test(`PR walkthrough: presents code and continues through ${name} and resumes after navigation and restart`, async () => {
    await closeSettings()
    const url = 'https://github.com/example/project/pull/42'
    await expect(combo('Agent settings')).toHaveText('codex · Codex')
    await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeDisabled()
    await page.getByLabel('PR URL', { exact: true }).fill(url)
    await choose('Agent settings', `${command} · ${name}`)
    await page.screenshot({ path: `test-results/walkthrough-${command}.png` })
    await page.getByRole('button', { name: 'Start walkthrough' }).click()
    await expect(page.getByRole('heading', { name: overviewTitle })).toBeVisible()
    await expect(
      page.getByText('The PR changes the fallback from zero to one for all callers.'),
    ).toBeVisible()
    const overviewLabel = `Overview · ${overviewTitle}`
    const index = page.getByRole('navigation', { name: 'Walkthrough steps' })
    await expect(index.getByRole('button')).toHaveCount(1)
    await expect(index.getByRole('button', { name: overviewLabel })).toHaveAttribute(
      'aria-current',
      'step',
    )
    const begin = page.getByRole('button', { name: 'Begin walkthrough', exact: true })
    await expect(begin).toHaveCount(2)
    const overviewBegin = page
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name: overviewTitle }) })
      .locator(begin)
    const composer = await page.locator('.composer').boundingBox()
    const button = await page.locator('.composer-area').locator(begin).boundingBox()
    if (!button || !composer) throw new Error('Expected the button and chatbox to be visible')
    expect(button.x).toBeGreaterThanOrEqual(composer.x + composer.width)
    expect(button.y).toBeLessThan(composer.y + composer.height)
    expect(button.y + button.height).toBeGreaterThan(composer.y)
    const overviewQuestion = 'Who uses this default?'
    await send(overviewQuestion)
    await expect(page.locator('.message.assistant').last()).toContainText(`Hello from ${name}`)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    await overviewBegin.click()
    const firstStep = page.getByRole('heading', { name: 'Resolve configuration' })
    await expect(firstStep).toBeInViewport()
    await expect(page.getByText('Step 1', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Next step' })).toBeVisible()
    await expect(page.locator('.code-line.remove')).toContainText('fallback = 0')
    await expect(page.locator('.code-line.add mark')).toHaveText('fallback')
    await expect(page.locator('.reference-card').nth(1)).toContainText('useConfig()')
    for (const kind of ['add', 'remove', 'source']) {
      const keyword = page.locator(`.code-line.${kind} .syntax-token`).first()
      await expect(keyword).toHaveCSS(
        'color',
        kind === 'source' ? 'rgb(210, 168, 255)' : 'rgb(255, 123, 114)',
      )
    }
    await expect(page.locator('.code-line.add mark .syntax-token')).toHaveCSS(
      'color',
      'rgb(121, 192, 255)',
    )
    await expect(
      page.getByRole('article').filter({ has: firstStep }).locator('.review-row'),
    ).toHaveCount(2)
    if (command === 'codex') await page.screenshot({ path: 'test-results/walkthrough-step.png' })
    const transcript = page.locator('.transcript')
    await expect(
      transcript.locator('.message.user').getByText('Begin walkthrough', { exact: true }),
    ).toHaveCount(0)
    const overview = transcript.getByRole('heading', { name: overviewTitle })
    await expect(transcript.getByRole('heading', { level: 2 })).toHaveText([
      overviewTitle,
      'Resolve configuration',
    ])
    await expect(overview).not.toBeInViewport()
    await transcript.evaluate((element) => element.scrollTo({ top: 0 }))
    await expect(overview).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Latest activity' })).toHaveCount(0)
    await expect(transcript.getByText(overviewQuestion, { exact: true })).toBeVisible()
    await expect(index.getByRole('button', { name: overviewLabel })).toHaveAttribute(
      'aria-current',
      'step',
    )
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    const first = (await getState()).sessions[0]
    expect(first.harness).toBe(command)
    await openSettings()
    await expect(page.getByRole('heading', { name: 'Integrations', exact: true })).toBeVisible()
    await closeSettings()
    await expect(page.getByRole('heading', { name: 'Resolve configuration' })).toBeVisible()
    await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
    let history = page.getByRole('list', { name: 'Saved walkthroughs' })
    await expect(history.getByRole('button')).toHaveCount(1)
    const savedWalkthrough = history.getByRole('button').filter({ hasText: url })
    await expect(savedWalkthrough).not.toContainText(/\b(Ready|Resume)\b/)
    await expect(savedWalkthrough).toBeEnabled()
    await savedWalkthrough.press('Enter')
    await expect(firstStep).toBeInViewport()
    await transcript.evaluate((element) => element.scrollTo({ top: 0 }))
    await expect(index.getByRole('button', { name: overviewLabel })).toHaveAttribute(
      'aria-current',
      'step',
    )
    await send('Explain the tests.')
    await expect(page.getByRole('heading', { name: 'Coverage today' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    await expectNativeResume(command, first.resumeId, 0)
    expect((await getState()).sessions).toHaveLength(1)
    await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'PR Walkthrough' })).toBeVisible()
    await page
      .getByLabel('PR URL', { exact: true })
      .fill('https://github.com/example/project/pull/43')
    await page.getByRole('button', { name: 'Start walkthrough' }).click()
    await expect(page.locator('.review-nav')).toContainText('/pull/43')
    const sessions = (await getState()).sessions
    expect(sessions).toHaveLength(2)
    expect(sessions[0].id).not.toBe(first.id)
    await app.close()
    await launch('PR Walkthrough')
    history = page.getByRole('list', { name: 'Saved walkthroughs' })
    await expect(history.getByRole('button')).toHaveCount(2)
    await page.screenshot({ path: `test-results/walkthrough-history-${command}.png` })
    await history.getByRole('button').filter({ hasText: url }).click()
    await expect(page.getByRole('heading', { name: 'Resolve configuration' })).toBeInViewport()
    await expect(page.getByText('Explain the tests.', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Coverage today' })).toBeVisible()
    await page.getByRole('button', { name: 'Next step' }).click()
    const secondStep = page.getByRole('heading', { name: 'Test the fallback' })
    await expect(secondStep).toBeInViewport()
    const reopenedIndex = page.getByRole('navigation', { name: 'Walkthrough steps' })
    const links = reopenedIndex.getByRole('button')
    const labels = [overviewLabel, 'Step 1 · Resolve configuration', 'Step 2 · Test the fallback']
    await expect(links).toHaveText(labels)
    await expect(links.last()).toHaveAttribute('aria-current', 'step')
    await expect(reopenedIndex.getByText(overviewLabel)).toBeHidden()
    await hoverIndexMarker(links.first())
    for (const label of labels) await expect(reopenedIndex.getByText(label)).toBeVisible()
    await links.first().click()
    await expect(page.getByRole('heading', { name: overviewTitle })).toBeInViewport()
    const reopenedTranscript = page.locator('.transcript')
    await reopenedTranscript.evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
    await expect(secondStep).toBeInViewport()
    await expect(links.last()).toHaveAttribute('aria-current', 'step')
    await page.mouse.move(0, 0)
    await links.first().press('Enter')
    await expect(reopenedIndex.getByText(labels[1])).toBeVisible()
    await expect(links.first()).toHaveAttribute('aria-current', 'step')
    await page.locator('.composer-area').getByRole('button', { name: 'Begin walkthrough' }).click()
    await expect(links.nth(1)).toHaveAttribute('aria-current', 'step')
    await expect(page.getByText('Explain the tests.', { exact: true })).toBeVisible()
    await expect(
      page.locator('.transcript').getByText('Continue walkthrough', { exact: true }),
    ).toHaveCount(0)
    await expect(links).toHaveCount(3)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    const earlierStepQuestion = 'Which callers share the default?'
    await send(earlierStepQuestion)
    await expect(reopenedTranscript.locator('.message.user .message-content').last()).toHaveText(
      earlierStepQuestion,
    )
    await expectNativeResume(command, first.resumeId, 1)
    const resumed = (await getState()).sessions
    expect(resumed).toHaveLength(2)
    expect(resumed.find((session) => session.id === first.id)).toMatchObject({
      prUrl: url,
      resumeId: first.resumeId,
    })
  })
}

test('adds a chosen or most visible code reference at the chat caret', async () => {
  await createWalkthrough('codex')
  await page.getByRole('button', { name: 'Begin walkthrough' }).first().click()
  const config = page.locator('figure').filter({ hasText: 'config.ts:1–1' })
  const usage = page.locator('figure').filter({ hasText: 'usage.ts:1–1' })
  await expect(config).toContainText('fallback = 1')
  await expect(usage).toContainText('useConfig()')
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(page.getByRole('heading', { name: 'Read configuration' })).toBeInViewport()

  const draft = page.getByRole('textbox', { name: 'Message your agent' })
  await draft.fill('Compare  with callers.')
  await draft.press('Meta+l')
  await expect(draft).toHaveValue('Compare  with callers.')
  await draft.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(8, 8))
  await usage.getByRole('button', { name: 'Add usage.ts:1–1 to chat' }).click()
  await expect(draft).toBeFocused()
  await expect(draft).toHaveValue('Compare `usage.ts:1–1` with callers.')
  await page.keyboard.insertText('?')
  await expect(draft).toHaveValue('Compare `usage.ts:1–1`? with callers.')

  const transcript = page.locator('.transcript')
  await config.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await transcript.evaluate((element) => element.scrollBy(0, -4))
  await expect(config).toBeInViewport({ ratio: 1 })
  await expect(usage).toBeInViewport({ ratio: 1 })
  await draft.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(8, 23))
  await page.keyboard.press('Meta+l')
  await expect(draft).toHaveValue('Compare `config.ts:1–1` with callers.')

  await transcript.evaluate((element) => element.scrollBy(0, 10))
  await expect(config).toBeInViewport({ ratio: 0.9 })
  await expect(config).not.toBeInViewport({ ratio: 1 })
  await expect(usage).toBeInViewport({ ratio: 1 })
  await config.getByRole('button', { name: 'Open config.ts in VS Code' }).focus()
  await page.keyboard.press('Meta+l')
  await expect(draft).toHaveValue('Compare `config.ts:1–1``usage.ts:1–1` with callers.')
  await expect(draft).toBeFocused()
  await draft.press('ControlOrMeta+z')
  await expect(draft).toHaveValue('Compare `config.ts:1–1` with callers.')
  await draft.press('Enter')
  await expect(transcript.locator('.message.user .message-content code').last()).toHaveText(
    'config.ts:1–1',
  )
})

test('keeps each walkthrough explanation beside its code while scrolling', async () => {
  await createWalkthrough('codex')
  await page.getByRole('button', { name: 'Begin walkthrough' }).first().click()
  const explanation = page.getByText('The default changes in one place.', { exact: true })
  const references = page.locator('.review-references').first()
  await expect(references).toContainText('useConfig()')
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(page.getByRole('heading', { name: 'Read configuration' })).toBeInViewport()

  const transcript = page.locator('.transcript')
  await references.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  const top = (locator: Locator) =>
    locator.evaluate((element) => element.getBoundingClientRect().top)
  const textTop = await top(explanation)
  const codeTop = await top(references)
  await transcript.evaluate((element) => element.scrollBy(0, 64))
  expect(await top(references)).toBeCloseTo(codeTop - 64, 0)
  expect(await top(explanation)).toBeCloseTo(textTop, 0)
  await expect(explanation).toBeInViewport({ ratio: 1 })

  const nextBlock = page.getByText('Callers share the same default.', { exact: true })
  await nextBlock.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await expect(explanation).not.toBeInViewport()

  await page.setViewportSize({ width: 720, height: 760 })
  await explanation.evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await transcript.evaluate((element) => element.scrollBy(0, 64))
  await expect(explanation).not.toBeInViewport()
  await expect(references).toBeInViewport()
})

test('keeps a long walkthrough scrollable with a compact index', async () => {
  await createWalkthrough('codex')
  await app.close()
  const file = join(env.SHERPA_DATA_DIR, 'sessions.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  for (let number = 1; number <= 32; number++) {
    const step = {
      title:
        number === 15
          ? 'Explain how the updated configuration reaches callers that still depend on the previous fallback behavior'
          : `Change ${number}`,
      step: [{ text: 'Walkthrough explanation.', codeRefs: [] }],
    }
    saved.sessions[0].messages.push({
      id: `step-${number}`,
      role: 'assistant',
      step,
      text: JSON.stringify(step),
      createdAt: Date.now(),
    })
  }
  await writeFile(file, JSON.stringify(saved))
  await launch('PR Walkthrough')
  await page.getByRole('list', { name: 'Saved walkthroughs' }).getByRole('button').click()

  const index = page.getByRole('navigation', { name: 'Walkthrough steps' })
  const markers = index.getByRole('button')
  await expect(markers).toHaveCount(33)
  await expect(markers.last()).toHaveAttribute('aria-current', 'step')
  await expect(markers.first()).toBeInViewport()
  await expect(markers.last()).toBeInViewport()
  await expect(page.locator('.transcript .review-step')).toHaveCount(33)
  for (const position of [0, 32, 15, 16]) await hoverIndexMarker(markers.nth(position))
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByRole('heading', { name: 'Change 16', exact: true })).toBeInViewport()
  await expect(markers.nth(16)).toHaveAttribute('aria-current', 'step')
  await page.locator('.transcript').evaluate((element) => element.scrollTo({ top: 0 }))
  await expect(page.getByRole('heading', { name: overviewTitle })).toBeInViewport()
  await expect(markers.first()).toHaveAttribute('aria-current', 'step')
})

test('walkthrough reuses a local checkout and stays pinned across branch changes and restarts', async () => {
  const checkouts = join(directory, 'checkouts')
  const borrowed = join(checkouts, 'renamed-project')
  await mkdir(checkouts)
  execFileSync('git', ['clone', env.SHERPA_FIXTURE_ORIGIN, borrowed], { stdio: 'pipe' })
  execFileSync('git', [
    '-C',
    borrowed,
    'remote',
    'set-url',
    'origin',
    'git@github.com:example/project.git',
  ])
  const checkoutDirectory = page.getByLabel('Checkout directory', { exact: true })
  const template = page.getByLabel('Worktree naming convention', { exact: true })
  const savedSettings = async () =>
    JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).walkthrough
  await expect(page.getByRole('button', { name: 'Save checkout settings' })).toHaveCount(0)
  await checkoutDirectory.fill('relative/path')
  await checkoutDirectory.press('Tab')
  await expect(page.getByRole('alert')).toContainText('Use an absolute checkout directory')
  await choose('Repository search depth', '2 — include organization folders')
  await expect.poll(savedSettings).toEqual({ searchDepth: 2 })

  await checkoutDirectory.fill(checkouts)
  expect(await savedSettings()).toEqual({ searchDepth: 2 })
  await checkoutDirectory.press('Tab')
  await expect(template).toBeFocused()
  await expect.poll(savedSettings).toEqual({ checkoutDirectory: checkouts, searchDepth: 2 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  await template.fill('{repo}-pr-{pr}')
  await closeSettings()
  await expect.poll(savedSettings).toEqual({
    checkoutDirectory: checkouts,
    worktreeNameTemplate: '{repo}-pr-{pr}',
    searchDepth: 2,
  })
  await page
    .getByLabel('PR URL', { exact: true })
    .fill('https://github.com/example/project/pull/42')
  await page.getByRole('button', { name: 'Start walkthrough', exact: true }).click()
  await expect(page.getByRole('heading', { name: overviewTitle })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  const session = (await getState()).sessions[0]
  expect(session.snapshot?.checkout).toEqual({ path: await realpath(borrowed), owned: false })
  await app.close()
  execFileSync('git', ['-C', borrowed, 'switch', 'main'], { stdio: 'pipe' })
  await writeFile(join(borrowed, 'config.ts'), 'local changes\n')
  await launch('Settings')
  await expect(page.getByLabel('Checkout directory', { exact: true })).toHaveValue(checkouts)
  await expect(combo('Repository search depth')).toHaveText('2 — include organization folders')
  await page.getByRole('region', { name: 'Checkout settings' }).screenshot({
    path: 'test-results/checkout-settings.png',
  })
  await closeSettings()
  await page.getByRole('list', { name: 'Saved walkthroughs' }).getByRole('button').click()
  await page
    .locator('.composer-area')
    .getByRole('button', { name: 'Begin walkthrough', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Resolve configuration' })).toBeVisible()
  expect(await readFile(join(session.cwd, 'head', 'config.ts'), 'utf8')).toBe(
    'const fallback = 1\n',
  )
  expect(await readFile(join(borrowed, 'config.ts'), 'utf8')).toBe('local changes\n')
  const openedUrls = await app.evaluateHandle(() => [] as string[])
  await app.evaluate(({ shell }, urls) => {
    shell.openExternal = async (url) => {
      urls.push(url)
    }
  }, openedUrls)
  await page.getByRole('button', { name: 'Open config.ts in VS Code' }).click()
  await page.getByRole('button', { name: 'Open usage.ts in VS Code' }).click()
  const header = page.locator('.review-nav')
  const editor = header.getByRole('button', { name: 'Open checkout in VS Code', exact: true })
  await expect(editor).toHaveText('')
  await editor.click()
  const prUrl = 'https://github.com/example/project/pull/42'
  const link = header.getByRole('link', { name: prUrl, exact: true })
  await expect(link).toHaveAttribute('href', prUrl)
  await expect(link).toHaveCSS('text-decoration-line', 'none')
  await link.hover()
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
  await link.click()
  await expect
    .poll(() => openedUrls.jsonValue())
    .toEqual([
      `vscode://file${encodeURI(session.cwd)}/head/config.ts:1:7`,
      `vscode://file${encodeURI(session.cwd)}/base/usage.ts:1:1`,
      `vscode://file${(await realpath(borrowed)).split('/').map(encodeURIComponent).join('/')}/`,
      prUrl,
    ])
  await header.screenshot({ path: 'test-results/checkout-editor-link.png' })
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(640, 600),
  )
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(640)
  const centers = await header.locator(':scope > *').evaluateAll((items) =>
    items.map((item) => {
      const { y, height } = item.getBoundingClientRect()
      return y + height / 2
    }),
  )
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1)
})

test('walkthrough validates URLs, supports empty configs, and uses newly configured commands', async () => {
  await app.close()
  await rm(env.SHERPA_CONFIG_FILE)
  await launch('PR Walkthrough')
  await expect(page.getByText('Add an integration to start your first walkthrough.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeDisabled()
  await page.getByRole('button', { name: 'Manage integrations' }).click()
  await addIntegration('pi', 'Work', 'my-agent')
  await closeSettings()
  await expect(combo('Agent settings')).toHaveText('Work · Pi')
  await page.getByLabel('PR URL', { exact: true }).fill('not a url')
  await page.getByRole('button', { name: 'Start walkthrough' }).click()
  expect((await getState()).sessions).toHaveLength(0)
  await page.getByLabel('PR URL', { exact: true }).fill('file:///tmp/pr')
  await page.getByRole('button', { name: 'Start walkthrough' }).click()
  await expect(page.getByRole('alert')).toContainText('HTTP or HTTPS')
  expect((await getState()).sessions).toHaveLength(0)
  const canonical = 'https://git.example.com/team/repo/pull/5'
  await page.getByLabel('PR URL', { exact: true }).fill(`${canonical}/files#diff-21153a83`)
  await page.getByRole('button', { name: 'Start walkthrough' }).click()
  await expect(page.getByRole('heading', { name: overviewTitle })).toBeVisible()
  expect((await getState()).sessions[0].prUrl).toBe(canonical)
  expect(JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).profiles[0].harness).toBe('pi')
  await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
  await expect(page.getByLabel('Agent type')).toHaveCount(0)
})

for (const command of ['codex', 'claude', 'pi'] as const) {
  test(`${command}: navigation preserves active walkthroughs, drafts, and pending approvals`, async () => {
    await closeSettings()
    await page
      .getByLabel('PR URL', { exact: true })
      .fill('https://github.com/example/project/pull/42')
    await choose('Agent settings', `${command} · ${agentNames[command]}`)
    await page.getByRole('button', { name: 'Start walkthrough' }).click()
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    const original = (await getState()).sessions[0]
    const header = page.locator('.review-nav')
    await expect(header.getByText('Ready', { exact: true })).toHaveCount(0)
    await send('wait')
    await expect(page.getByRole('button', { name: 'Stop turn' })).toBeVisible()
    await expect(header.getByText('Working', { exact: true })).toHaveCount(0)
    await page.getByLabel('Message your agent').fill('Check this later.')
    await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
    const history = page.getByRole('list', { name: 'Saved walkthroughs' })
    await expect(history).toContainText('Working')
    await history.getByRole('button').filter({ hasText: '/pull/42' }).click()
    await expect(page.getByRole('button', { name: 'Stop turn' })).toBeVisible()
    await expect(page.getByLabel('Message your agent')).toHaveValue('Check this later.')
    await openSettings()
    expect((await getState()).sessions.find((session) => session.id === original.id)?.status).toBe(
      'running',
    )
    await createWalkthrough('codex', 43)
    await expect(page.locator('.message.assistant')).toHaveCount(1)
    await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
    await history.getByRole('button').filter({ hasText: '/pull/42' }).click()
    await expect(page.getByRole('button', { name: 'Stop turn' })).toBeVisible()
    await expect(page.getByText('Turn stopped.')).toHaveCount(0)
    await expect(page.getByLabel('Message your agent')).toHaveValue('Check this later.')
    await page.getByRole('button', { name: 'Stop turn' }).click()
    await expect(page.getByText('Turn stopped.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()

    await send('background')
    await expect(page.getByRole('button', { name: 'Stop turn' })).toBeVisible()
    await openSettings()
    await writeFile(env.SHERPA_FIXTURE_COMPLETE, 'finish')
    await expect
      .poll(
        async () =>
          (await getState()).sessions.find((session) => session.id === original.id)?.status,
      )
      .toBe('idle')
    await closeSettings()
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    await expect(page.locator('.message.assistant').last()).toHaveText(
      /Finished while you were away\./,
    )
    await expect(page.locator('.message.assistant')).toHaveCount(2)

    await send('approval')
    await expect(page.getByRole('region', { name: 'Approval request' })).toBeVisible()
    await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
    await expect(history).toContainText('Needs input')
    await history.getByRole('button').filter({ hasText: '/pull/42' }).click()
    await page.getByRole('button', { name: 'Allow once' }).click()
    await expect(page.locator('.message.assistant').last()).toContainText('Approved by you.')
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  })
}

test('the start screen remembers the last walkthrough profile across navigation and restart', async () => {
  await addIntegration('codex', 'Review agent')
  await createWalkthrough('Review agent')
  await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
  await expect(combo('Agent settings')).toHaveText('Review agent · Codex')
  await choose('Agent settings', 'pi · Pi')

  await openSettings()
  await page.getByRole('button', { name: 'Edit Review agent', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Renamed agent')
  await page.getByRole('button', { name: 'Save settings', exact: true }).click()
  await expect(combo('Integration')).toHaveCount(0)
  await app.close()
  await launch('PR Walkthrough')
  await expect(combo('Agent settings')).toHaveText('Renamed agent · Codex')

  await openSettings()
  await page.getByRole('button', { name: 'Delete Renamed agent', exact: true }).click()
  await closeSettings()
  await expect(combo('Agent settings')).toHaveText('codex · Codex')
})

test('walkthrough exposes config errors and recovers after retry', async () => {
  await app.close()
  const config = await readFile(env.SHERPA_CONFIG_FILE, 'utf8')
  await writeFile(env.SHERPA_CONFIG_FILE, '{broken')
  await launch('PR Walkthrough')
  await expect(page.getByRole('alert')).toContainText('The file is unchanged')
  await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeDisabled()
  await writeFile(env.SHERPA_CONFIG_FILE, config)
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(combo('Agent settings')).toHaveText('codex · Codex')
})

test('settings manages integrations without launching or listing standalone sessions', async () => {
  await createWalkthrough('codex')
  await app.close()
  const path = join(env.SHERPA_DATA_DIR, 'sessions.json')
  const data = JSON.parse(await readFile(path, 'utf8'))
  data.sessions.push({
    ...data.sessions[0],
    id: 'legacy-basic',
    title: 'Older standalone conversation',
    prUrl: undefined,
    snapshot: undefined,
    resumeId: undefined,
    messages: [],
  })
  await writeFile(path, JSON.stringify(data))
  await launch('Settings')
  await expect(page.getByRole('heading', { name: 'Integrations', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Checkout settings', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'codex', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Recent sessions' })).toHaveCount(0)
  await expect(page.getByText('Older standalone conversation')).toHaveCount(0)
  await expect(page.getByLabel('Message your agent')).toHaveCount(0)
  await page.getByRole('button', { name: 'Clone codex', exact: true }).click()
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused()
  await page.getByLabel('Name', { exact: true }).fill('Review agent')
  await page.getByRole('button', { name: 'Save settings', exact: true }).click()
  expect((await getState()).sessions).toHaveLength(2)
  await page.screenshot({ path: 'test-results/settings.png' })
  await closeSettings()
  await expect(
    page.getByRole('list', { name: 'Saved walkthroughs' }).getByRole('button'),
  ).toHaveCount(1)
  await expect(page.getByText('Older standalone conversation')).toHaveCount(0)
  await choose('Agent settings', 'Review agent · Codex')
  await expect(combo('Agent settings')).toHaveText('Review agent · Codex')
  const url = 'https://github.com/example/project/pull/43'
  await page.getByLabel('PR URL', { exact: true }).fill(url)
  await page.getByRole('button', { name: 'Manage integrations' }).click()
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await closeSettings()
  await expect(page.getByLabel('PR URL', { exact: true })).toHaveValue(url)
  await expect(combo('Agent settings')).toHaveText('Review agent · Codex')
})

test('creates integration-specific settings and preserves them across fresh installations', async () => {
  await expect(page.locator('.command-label strong')).toHaveText(['codex', 'claude', 'pi'])
  await page.getByRole('button', { name: 'Add integration' }).click()
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeDisabled()
  await expect(page.locator('.integration-editor').getByRole('textbox')).toHaveCount(0)
  await choose('Integration', 'Pi')
  await page.getByLabel('Name', { exact: true }).fill('Pi Work')
  await page.getByLabel('Provider', { exact: true }).fill('openai')
  await page.getByLabel('Model', { exact: true }).fill('test-model')
  await choose('Thinking level', 'high')
  await expect(combo('Approval policy')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/pi-settings.png' })
  await page.getByRole('button', { name: 'Save settings' }).click()
  const config = JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8'))
  expect(config.version).toBe(2)
  expect(config.profiles.at(-1)).toMatchObject({
    name: 'Pi Work',
    harness: 'pi',
    options: { provider: 'openai', model: 'test-model', thinking: 'high' },
  })
  expect(config.profiles.at(-1)).not.toHaveProperty('command')
  await app.close()
  env.SHERPA_DATA_DIR = join(directory, 'fresh-install-data')
  await launch()
  await createWalkthrough('Pi Work')
  await send('hello')
  await expect(page.locator('.message.assistant').last()).toContainText('Hello from Pi')
  expect(JSON.parse(await readFile(env.SHERPA_FIXTURE_ARGV, 'utf8'))).toEqual([
    '--mode',
    'rpc',
    '--tools',
    'read,grep,find,ls,submit_walkthrough',
    '--extension',
    expect.stringMatching(/pi-walkthrough\.mjs$/),
    '--provider',
    'openai',
    '--model',
    'test-model',
    '--thinking',
    'high',
  ])
})

test('cancels edits, validates Pi provider/model, and resets options when changing integrations', async () => {
  const original = await readFile(env.SHERPA_CONFIG_FILE, 'utf8')
  await page.getByRole('button', { name: 'Edit codex', exact: true }).click()
  await page.getByLabel('Model', { exact: true }).fill('discard')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).toBe(original)
  await page.getByRole('button', { name: 'Edit codex', exact: true }).click()
  await page.getByLabel('Model', { exact: true }).press('Escape')
  await expect(combo('Integration')).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit codex', exact: true }).click()
  await combo('Approval policy').focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(combo('Approval policy')).toBeFocused()
  await choose('Approval policy', 'Never ask')
  await choose('Approval policy', 'Agent default')
  await expect(combo('Approval policy')).toHaveText('Agent default')
  await choose('Approval policy', 'Never ask')
  await page.getByLabel('CODEX_HOME', { exact: true }).fill('/tmp/codex-config')
  await choose('Integration', 'Pi')
  await expect(page.getByLabel('PI_CODING_AGENT_DIR', { exact: true })).toHaveValue('')
  await page.getByLabel('Provider', { exact: true }).fill('openai')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByRole('alert')).toContainText('requires a model')
  expect(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).toBe(original)
  await choose('Integration', 'Claude Code')
  await expect(page.getByLabel('Provider', { exact: true })).toHaveCount(0)
  await expect(combo('Approval policy')).toHaveCount(0)
  await page.getByLabel('Name', { exact: true }).fill('Claude Work')
  await page.getByLabel('Model', { exact: true }).fill('sonnet')
  await choose('Effort', 'high')
  await choose('Permission mode', 'Accept file edits')
  await page.getByLabel('Maximum turns').fill('8')
  await page.screenshot({ path: 'test-results/claude-settings.png' })
  await page.getByRole('button', { name: 'Save settings' }).click()
  const saved = JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8'))
  expect(saved.profiles[0]).toEqual({
    id: 'codex',
    name: 'Claude Work',
    harness: 'claude',
    options: { model: 'sonnet', effort: 'high', permissionMode: 'acceptEdits', maxTurns: 8 },
  })
  await createWalkthrough('Claude Work')
  await send('hello')
  await expect(page.locator('.message.assistant').last()).toContainText('Hello from Claude Code')
})

test('edits Codex settings and applies the selected permission policy', async () => {
  await page.getByRole('button', { name: 'Edit codex', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Luna')
  await page.getByLabel('Model', { exact: true }).fill('test-model')
  await choose('Reasoning effort', 'medium')
  await choose('Approval policy', 'Never ask')
  await choose('Sandbox', 'Full access')
  await page.screenshot({ path: 'test-results/codex-settings.png' })
  await page.getByRole('button', { name: 'Save settings' }).click()
  await app.close()
  await launch()
  await createWalkthrough('Luna')
  const header = page.locator('.review-nav')
  await expect(header.getByRole('button', { name: 'Walkthroughs' })).toHaveText('')
  await expect(header).not.toContainText(/Luna|Code Sherpa|Walkthroughs/)
  expect((await getState()).sessions[0].settings).toMatchObject({
    name: 'Luna',
    options: { sandbox: 'danger-full-access' },
  })
  const trace = (await readFile(env.SHERPA_FIXTURE_TRACE, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  expect(trace.find((record) => record.method === 'thread/start').params).toMatchObject({
    model: 'test-model',
    approvalPolicy: 'never',
    sandbox: 'read-only',
    config: { model_reasoning_effort: 'medium' },
  })
  await send('approval')
  await expect(page.locator('.message.assistant').last()).toContainText(
    'Command ran without approval.',
  )
  await expect(page.getByRole('button', { name: 'Allow once' })).toHaveCount(0)
})

test('deletes profiles including the default and final entry across restarts', async () => {
  await page.getByRole('button', { name: 'Delete codex', exact: true }).click()
  await expect(page.locator('.command-label strong')).toHaveText(['claude', 'pi'])
  expect(
    JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).defaultProfileId,
  ).toBeUndefined()
  await app.close()
  await launch()
  await page.getByRole('button', { name: 'Delete claude', exact: true }).click()
  await page.getByRole('button', { name: 'Delete pi', exact: true }).click()
  await expect(page.getByText('No integrations saved.', { exact: false })).toBeVisible()
  expect(JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8')).profiles).toEqual([])
  await addIntegration('codex')
  await createWalkthrough('Codex')
})

test('migrates old profiles and requires review for unsupported command flags', async () => {
  await app.close()
  await writeFile(
    env.SHERPA_CONFIG_FILE,
    JSON.stringify({
      version: 1,
      profiles: [
        { id: 'legacy', name: 'Old Work', command: 'codex --model example --profile work' },
        { id: 'known', name: 'Known', command: 'pi --model example --thinking high' },
      ],
    }),
  )
  await launch()
  await expect(page.getByRole('button', { name: 'Edit Old Work', exact: true })).toBeEnabled()
  await closeSettings()
  await page
    .getByLabel('PR URL', { exact: true })
    .fill('https://github.com/example/project/pull/42')
  await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeDisabled()
  await choose('Agent settings', 'Known · Pi')
  await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeEnabled()
  await openSettings()
  await page.getByRole('button', { name: 'Edit Old Work' }).click()
  await expect(page.getByLabel('Model', { exact: true })).toHaveValue('example')
  await expect(page.getByText('Unsupported argument: --profile')).toBeVisible()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await createWalkthrough('Old Work')
  await send('hello')
  await expect(page.locator('.message.assistant').last()).toContainText('Hello from Codex')
  const config = JSON.parse(await readFile(env.SHERPA_CONFIG_FILE, 'utf8'))
  expect(config.version).toBe(2)
  expect(config.profiles[0]).not.toHaveProperty('migration')
})

test('Codex: chat, tools, approvals, questions, cancellation, and returning to walkthroughs', async () => {
  await createWalkthrough('codex')
  await send('hello')
  await expect(page.locator('.message.assistant').last()).toContainText('Hello from Codex')
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await page.locator('.tool-message').getByRole('button').first().click()
  await expect(page.locator('.tool-body')).toContainText('A project readme.')
  await send('approval')
  await page.getByRole('button', { name: 'Deny', exact: true }).click()
  await expect(page.locator('.message.assistant').last()).toContainText('Denied by you.')
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await send('question')
  await page.getByRole('radio', { name: 'Green', exact: true }).click()
  await page.getByRole('button', { name: 'Send answer' }).click()
  await expect(page.locator('.message.assistant').last()).toContainText('You chose Green.')
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await send('wait')
  await page.getByRole('button', { name: 'Stop turn' }).click()
  await expect(page.getByText('Turn stopped.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/conversation.png' })
  expect(
    await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require),
  ).toBe('undefined')
  await expect(
    page.evaluate(() => window.sherpa?.openExternal('file:///etc/passwd')),
  ).rejects.toThrow('Only web links')
  await expect(
    page.evaluate(() => window.sherpa?.createSession({ profileId: 'unknown', cwd: '/' })),
  ).rejects.toThrow()
  await send('wait')
  await openSettings()
  await expect.poll(async () => (await getState()).sessions[0].status).toBe('running')
  await createWalkthrough('pi', 43)
  await expect(page.locator('.message.assistant')).toHaveCount(1)
  await page.getByRole('button', { name: 'Walkthroughs', exact: true }).click()
  await page
    .getByRole('list', { name: 'Saved walkthroughs' })
    .getByRole('button')
    .filter({ hasText: '/pull/42' })
    .click()
  await expect(page.getByRole('button', { name: 'Stop turn' })).toBeVisible()
  await page.getByRole('button', { name: 'Stop turn' }).click()
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
})

for (const [command, name] of [
  ['pi', 'Pi'],
  ['claude', 'Claude Code'],
]) {
  test(`${name}: streaming and approvals through the selected command`, async () => {
    await createWalkthrough(command)
    await send('hello')
    await expect(page.locator('.message.assistant').last()).toContainText(`Hello from ${name}`)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    await send('approval')
    await page.getByRole('button', { name: 'Allow once' }).click()
    await expect(page.locator('.message.assistant').last()).toContainText('Approved by you.')
  })
}

test('recovers a legacy session with reviewed settings and retains its native conversation', async () => {
  await createWalkthrough('codex')
  await send('hello')
  await expect(page.locator('.message.assistant').last()).toContainText('Hello from Codex')
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  const original = (await getState()).sessions[0]
  await app.close()
  const path = join(env.SHERPA_DATA_DIR, 'sessions.json')
  const data = JSON.parse(await readFile(path, 'utf8'))
  delete data.sessions[0].settings
  data.sessions[0].launchCommand = 'codex --profile old'
  await writeFile(path, JSON.stringify(data))
  await launch('PR Walkthrough')
  await page.getByRole('list', { name: 'Saved walkthroughs' }).getByRole('button').click()
  await expect(
    page.getByText('This session’s old command needs review.', { exact: false }),
  ).toBeVisible()
  await choose('Resume with settings', 'codex')
  await page.getByRole('button', { name: 'Use these settings' }).click()
  await expect(combo('Resume with settings')).toHaveCount(0)
  await send('continue')
  await expect(page.locator('.message.assistant')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
  await expectNativeResume('codex', original.resumeId, 1)
  expect((await getState()).sessions[0].id).toBe(original.id)
})

for (const [harness, variable] of [
  ['codex', 'CODEX_HOME'],
  ['claude', 'CLAUDE_CONFIG_DIR'],
  ['pi', 'PI_CODING_AGENT_DIR'],
]) {
  test(`${harness}: configuration directory reaches the process and survives profile edits and restart`, async () => {
    const configured = join(directory, 'agent home with spaces')
    await page.getByRole('button', { name: `Edit ${harness}`, exact: true }).click()
    await page.getByLabel(variable, { exact: true }).fill(configured)
    await page.getByRole('button', { name: 'Save settings' }).click()
    await createWalkthrough(harness)
    await send('original account')
    await expect(page.locator('.message.assistant')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    const original = (await getState()).sessions[0]
    expect(original.settings?.configDir).toBe(configured)
    expect(JSON.parse(await readFile(env.SHERPA_FIXTURE_ENV, 'utf8'))[variable]).toBe(configured)
    await openSettings()
    await page.getByRole('button', { name: `Edit ${harness}`, exact: true }).click()
    await expect(page.getByLabel(variable, { exact: true })).toHaveValue(configured)
    await page.getByLabel(variable, { exact: true }).fill('')
    await page.getByRole('button', { name: 'Save settings' }).click()
    expect(
      (await getState()).config.profiles.find((profile) => profile.id === harness),
    ).not.toHaveProperty('configDir')
    await app.close()
    await launch('PR Walkthrough')
    await page.getByRole('list', { name: 'Saved walkthroughs' }).getByRole('button').click()
    await send('continue with original account')
    await expect(page.locator('.message.assistant')).toHaveCount(3)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    expect(JSON.parse(await readFile(env.SHERPA_FIXTURE_ENV, 'utf8'))[variable]).toBe(configured)
    expect((await getState()).sessions[0].resumeId).toBe(original.resumeId)
    await openSettings()
    await createWalkthrough(harness)
    await send('inherited account')
    await expect(page.locator('.message.assistant')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeVisible()
    const childEnv = JSON.parse(await readFile(env.SHERPA_FIXTURE_ENV, 'utf8'))
    for (const key of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'PI_CODING_AGENT_DIR'])
      expect(childEnv[key]).toBe(env[key])
  })
}
