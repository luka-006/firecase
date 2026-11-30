import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CONSENT_VERSION,
  META_PIXEL_SRC,
  claimOnce,
  euMetaPixelId,
  usMetaPixelId,
  installMetaPixel,
  parseConsent,
  purchaseDedupeKey,
  purchaseParams,
  shouldLoadMetaPixel,
  viewContentParams,
} from './meta-pixel.ts'

test('unset or blank pixel id stays off and does not throw', () => {
  const prev = process.env.NEXT_PUBLIC_META_PIXEL_ID
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID
  assert.equal(euMetaPixelId(), '')
  assert.equal(shouldLoadMetaPixel('all', CONSENT_VERSION, euMetaPixelId()), false)
  process.env.NEXT_PUBLIC_META_PIXEL_ID = '   '
  assert.equal(euMetaPixelId(), '')
  assert.equal(shouldLoadMetaPixel('all', CONSENT_VERSION, ''), false)
  if (prev === undefined) delete process.env.NEXT_PUBLIC_META_PIXEL_ID
  else process.env.NEXT_PUBLIC_META_PIXEL_ID = prev
})

test('the US shop uses the same pixel unless it has its own', () => {
  const prevEu = process.env.NEXT_PUBLIC_META_PIXEL_ID
  const prevUs = process.env.META_PIXEL_ID
  process.env.NEXT_PUBLIC_META_PIXEL_ID = '2530764860789773'
  delete process.env.META_PIXEL_ID
  assert.equal(usMetaPixelId(), '2530764860789773')
  process.env.META_PIXEL_ID = '  '
  assert.equal(usMetaPixelId(), '2530764860789773')
  process.env.META_PIXEL_ID = '111'
  assert.equal(usMetaPixelId(), '111')
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID
  delete process.env.META_PIXEL_ID
  assert.equal(usMetaPixelId(), '')
  if (prevEu === undefined) delete process.env.NEXT_PUBLIC_META_PIXEL_ID
  else process.env.NEXT_PUBLIC_META_PIXEL_ID = prevEu
  if (prevUs === undefined) delete process.env.META_PIXEL_ID
  else process.env.META_PIXEL_ID = prevUs
})

test('pixel loads only after the current marketing consent', () => {
  const id = '2530764860789773'
  assert.equal(parseConsent('all', null), null)
  assert.equal(parseConsent('all', '1'), null)
  assert.equal(parseConsent('necessary', CONSENT_VERSION), 'necessary')
  assert.equal(shouldLoadMetaPixel(null, CONSENT_VERSION, id), false)
  assert.equal(shouldLoadMetaPixel('necessary', CONSENT_VERSION, id), false)
  assert.equal(shouldLoadMetaPixel('all', CONSENT_VERSION, id), true)
  assert.equal(shouldLoadMetaPixel('all', CONSENT_VERSION, '  '), false)
})

test('ViewContent carries the product name, euro value and EUR', () => {
  assert.deepEqual(viewContentParams({ id: 11, name: 'Zephyr', value: 29.9, currency: 'eur' }), {
    content_ids: ['11'],
    content_name: 'Zephyr',
    content_type: 'product',
    value: 29.9,
    currency: 'EUR',
  })
})

test('Purchase uses the order total in EUR and is claimed once', () => {
  assert.deepEqual(purchaseParams({ value: 34.89, currency: 'eur', contentIds: ['11', 'set-built'], numItems: 3 }), {
    value: 34.89,
    currency: 'EUR',
    content_ids: ['11', 'set-built'],
    content_type: 'product',
    num_items: 3,
  })
  const key = purchaseDedupeKey('order-abc')
  assert.equal(key, 'fc_px_order-abc')
  const store = new Map<string, string>()
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
  assert.equal(claimOnce(storage, key), true)
  assert.equal(claimOnce(storage, key), false)
})

test('install inserts the Meta script only when called, and only once', () => {
  const created: { src: string; async: boolean }[] = []
  const inserted: unknown[] = []
  const events: string[] = []
  const doc = {
    createElement: () => {
      const el = { src: '', async: false }
      created.push(el)
      return el
    },
    getElementsByTagName: () => [{ parentNode: { insertBefore(node: unknown) { inserted.push(node) } } }],
    head: { appendChild() { throw new Error('head fallback should not run') } },
    documentElement: { appendChild() {} },
  }
  const win: { fbq?: { queue?: unknown[] }; dispatchEvent: (e: Event) => boolean } = {
    dispatchEvent: (e: Event) => { events.push(e.type); return true },
  }
  assert.equal(created.length, 0)
  assert.equal(installMetaPixel('2530764860789773', { win: win as never, doc: doc as never }), true)
  assert.equal(created.length, 1)
  assert.equal(created[0].async, true)
  assert.equal(created[0].src, META_PIXEL_SRC)
  assert.equal(created[0].src.includes('connect.facebook.net'), true)
  assert.equal(inserted.length, 1)
  assert.equal(events[0], 'fc:pixel-ready')
  const queued = win.fbq!.queue!
  assert.equal(queued.length, 2)
  assert.deepEqual([...(queued[0] as ArrayLike<unknown>)], ['init', '2530764860789773'])
  assert.deepEqual([...(queued[1] as ArrayLike<unknown>)], ['track', 'PageView'])
  assert.equal(installMetaPixel('2530764860789773', { win: win as never, doc: doc as never }), false)
  assert.equal(created.length, 1)
})
