/**
 * Checks the EU shop does not contact Meta before cookie consent, then does after accept.
 * Run with the dev server up: NEXT_PUBLIC_META_PIXEL_ID=2530764860789773 npm run dev
 *   node scripts/meta-pixel-browser.mjs http://localhost:3000
 */
import { chromium, firefox } from 'playwright'

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '')
const META = /facebook\.net|facebook\.com/i

function track(page) {
  const hits = []
  page.on('request', (req) => {
    const url = req.url()
    if (META.test(url)) hits.push(url)
  })
  return hits
}

async function clickName(page, name) {
  const btn = page.getByRole('button', { name })
  await btn.waitFor({ state: 'visible' })
  // Dev overlay sits on top of the page; a DOM click still runs the button's handler.
  await btn.evaluate((el) => el.click())
}

async function open(browserType, label) {
  const browser = await browserType.launch()
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    userAgent: browserType === firefox
      ? 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0'
      : undefined,
    locale: 'hr-HR',
  })
  const page = await context.newPage()
  const hits = track(page)
  const fail = (msg) => {
    throw new Error(`${label}: ${msg}`)
  }
  await page.goto(base + '/', { waitUntil: 'load' })
  const html = await page.content()
  if (META.test(html)) fail('Meta host is in the HTML before consent')
  if (hits.length) fail('request before consent: ' + hits.join(', '))

  await clickName(page, 'Samo nužni')
  await page.waitForTimeout(500)
  if (hits.length) fail('request after reject: ' + hits.join(', '))
  await page.reload({ waitUntil: 'load' })
  if (hits.length) fail('request after reject reload: ' + hits.join(', '))

  await context.clearCookies()
  await page.evaluate(() => localStorage.clear())
  await page.goto(base + '/', { waitUntil: 'load' })
  if (hits.length) fail('request on return before consent: ' + hits.join(', '))

  const pixelRequest = page.waitForRequest((req) => META.test(req.url()) && req.url().includes('fbevents.js'), { timeout: 8000 })
  await clickName(page, 'Prihvatite sve')
  try {
    await pixelRequest
  } catch (e) {
    const state = await page.evaluate(() => ({
      consent: localStorage.getItem('fc_consent'),
      version: localStorage.getItem('fc_consent_v'),
      src: document.querySelector('script[src*="facebook"]')?.getAttribute('src') || '',
      fbq: typeof window.fbq,
    }))
    fail('no fbevents request after accept ' + JSON.stringify(state) + ' hits=' + hits.join(' | '))
  }
  const src = await page.evaluate(() => document.querySelector('script[src*="connect.facebook.net"]')?.getAttribute('src') || '')
  if (!src.includes('https://connect.facebook.net/en_US/fbevents.js')) fail('script src missing after accept: ' + src)
  const queued = await page.evaluate(() => {
    const fbq = window.fbq
    if (!fbq) return null
    const queue = fbq.queue ? [...fbq.queue].map((a) => [...a]) : []
    return { hasFbq: true, queue }
  })
  if (!queued?.hasFbq) fail('fbq missing after accept')

  const beforeNav = hits.length
  await clickName(page, 'Izbornik')
  await page.locator('nav.drawer a[href="/trgovina"]').evaluate((el) => el.click())
  await page.waitForURL('**/trgovina')
  await page.waitForTimeout(400)
  const pageViews = await page.evaluate(() => {
    const fbq = window.fbq
    const queue = fbq?.queue ? [...fbq.queue].map((a) => [...a]) : []
    return queue.filter((a) => a[0] === 'track' && a[1] === 'PageView').length
  })
  if (hits.length <= beforeNav && pageViews < 1) fail('no PageView after client navigation')

  await page.goto(base + '/en', { waitUntil: 'load' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'load' })
  const enHitsBefore = hits.length
  await clickName(page, 'Accept all')
  await page.waitForFunction(() => !!window.fbq, null, { timeout: 8000 })
  if (hits.length === enHitsBefore) fail('English shop did not request Meta after accept')

  await browser.close()
  console.log(`${label}: ok (${hits.length} Meta requests, all after consent)`)
}

const errors = []
for (const [type, label] of [[chromium, 'chromium'], [firefox, 'firefox-mobile']]) {
  try {
    await open(type, label)
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e))
    console.error(e)
  }
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
