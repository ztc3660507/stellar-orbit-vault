import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'D:/Codex/Tools/playwright-browsers/chromium_headless_shell-1243/chrome-headless-shell-win64/chrome-headless-shell.exe',
].find((p) => p && existsSync(p))
const out = '.qa'
mkdirSync(out, { recursive: true })
const site = await preview({ root: 'web', preview: { host: '127.0.0.1', port: 0, open: false } })
const url = site.resolvedUrls.local[0]
let browser
const report = []
try {
  browser = await chromium.launch({ executablePath, headless: true })
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      isMobile: width < 500,
      hasTouch: width < 500,
      reducedMotion: 'reduce',
    })
    const issues = []
    const item = { width, height, issues }
    report.push(item)
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 250))
    })
    page.on('requestfailed', (r) => console.log('Request failed', r.url(), r.failure()?.errorText))
    await page.goto(url)
    await page.waitForTimeout(1200)
    const shot = async (name) => {
      await page.evaluate(() => window.scrollTo(0, 0))
      if (name === 'dashboard') await page.screenshot({ path: out + '/' + width + 'x' + height + '.png' })
      await page.screenshot({ path: out + '/' + width + '-' + name + '.png', fullPage: true })
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      item[name + 'Overflow'] = overflow
      assert.equal(overflow, 0)
    }
    console.log(width, issues)
    await shot('initial')
    if (process.argv.includes('--quick')) continue
    await page.getByRole('heading', { name: 'Treasury overview' }).waitFor({ timeout: 6000 })
    await page.locator('.telemetry .ok, .banner').first().waitFor({ timeout: 28000 })
    item.network = await page.locator('.telemetry').innerText()
    console.log(item.network)
    await shot('dashboard')
    assert.match(item.network, /Live RPC/)
    const result = page.locator('.work .result')
    const scenario = page.locator('select')
    const run = page.locator('button.primary')
    const expected = [
      'Policy checks passed',
      'PerTxCapExceeded',
      'ReceiptReplayed',
      'UnauthorizedMerchant',
      'AgentFrozen',
    ]
    for (const live of [false, true]) {
      if (live) await page.getByRole('button', { name: 'Live RPC' }).click()
      for (const i of [0, 1, 2, 3, 4]) {
        await scenario.selectOption(String(i))
        const target = live && i === 0 ? 'Confirmed' : expected[i]
        for (let n = 0; n < (live ? 3 : 1); n++) {
          await run.click()
          await result.waitFor()
          if ((await result.innerText()).includes(target)) break
        }
        const actual = await result.innerText()
        console.log(width, live, i, actual.slice(0, 65))
        assert.ok(actual.includes(target), actual)
        item[(live ? 'live' : 'local') + i] = actual.split('\n')[0]
        if (live && i === 1) await shot('attack')
      }
    }
    await page.getByRole('button', { name: 'Local', exact: true }).click()
    await page.getByRole('button', { name: 'Reset' }).click()
    await page.getByLabel('Amount in XLM').fill('0.0000001')
    await page.getByLabel('Receipt nonce').fill('123')
    await run.click()
    assert.match(await result.innerText(), /Policy checks passed/)
    const lab = page.locator('.lab .result')
    await page.locator('.text-action').click()
    assert.match(await lab.innerText(), /Beta freeze verified/)
    await page.locator('.lab .gold-btn').click()
    assert.match(await lab.innerText(), /signature verified/)
    await page.getByRole('button', { name: 'Tamper' }).click()
    assert.match(await lab.innerText(), /rejected/)
    await page.getByRole('button', { name: 'Probe kill-switch' }).click()
    await page.getByRole('button', { name: 'Probe kill-switch' }).waitFor()
    item.freeze = await lab.innerText()
    console.log(item.freeze)
    assert.match(item.freeze, /Crypto/)
    await page.locator('.agent-row').first().click()
    await page.locator('.ledger-row button').first().click()
    assert.equal(await page.locator('a.hash').count(), 9)
    await shot('interactive')
    await page.getByRole('button', { name: 'Connect wallet' }).click()
    await page.locator('.notice').waitFor({ timeout: 10000 })
    item.wallet = await page.locator('.notice').innerText()
    await page.route('https://soroban-testnet.stellar.org/**', (route) =>
      route.fulfill({ json: { jsonrpc: '2.0', id: 1, error: { message: 'Offline' } } }),
    )
    await page.reload()
    await page.locator('.banner').waitFor({ timeout: 10000 })
    await shot('snapshot')
    assert.deepEqual(issues, [])
    await page.close()
  }
} finally {
  writeFileSync(out + '/report.json', JSON.stringify(report, null, 2))
  await browser?.close()
  await site.close()
}
