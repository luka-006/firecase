import assert from 'node:assert/strict'
import test from 'node:test'
import { FEATURED_SET_SLUG, pickFeaturedSet, type FeaturedSetRow } from './featured-set.ts'
import { slugifyHr } from './product-slug.mjs'

const caseRow = (id: number, slug: string, priceCents: number, extra: Partial<FeaturedSetRow> = {}): FeaturedSetRow => ({
  id, slug, kind: 'product', active: true, priceCents, images: [`https://x/${slug}.png`], ...extra,
})
const setRow = (extra: Partial<FeaturedSetRow> = {}): FeaturedSetRow => ({
  id: 50,
  slug: FEATURED_SET_SLUG,
  kind: 'set',
  active: true,
  priceCents: 1999,
  images: ['https://x/bozicni-set-1.jpg', 'https://x/bozicni-set-2.jpg'],
  setItems: [
    { productId: 16, slug: 'ornament', colour: 'Antik bronca, arabeska' },
    { productId: 38, slug: 'marble', colour: 'Zelena' },
    { productId: 11, slug: 'filigran', colour: 'Zlatna' },
  ],
  ...extra,
})
const cases = [caseRow(16, 'ornament', 799), caseRow(38, 'marble', 899), caseRow(11, 'filigran', 799)]

test('the slug the homepage looks for is the one a "Božićni set" proposal gets on accept', () => {
  assert.equal(slugifyHr('Božićni set'), FEATURED_SET_SLUG)
})

test('a published set shows with its first photo, price and the separate total', () => {
  const view = pickFeaturedSet([...cases, setRow()])
  assert.ok(view)
  assert.equal(view.image, 'https://x/bozicni-set-1.jpg')
  assert.equal(view.priceCents, 1999)
  assert.equal(view.separateCents, 2497)
  assert.deepEqual(view.parts.map((p) => [p.product.slug, p.ref.colour]), [
    ['ornament', 'Antik bronca, arabeska'],
    ['marble', 'Zelena'],
    ['filigran', 'Zlatna'],
  ])
})

test('nothing shows until the set exists and is published', () => {
  assert.equal(pickFeaturedSet(cases), null, 'no set yet (proposal not accepted)')
  assert.equal(pickFeaturedSet([...cases, setRow({ active: false })]), null, 'accepted but hidden')
  assert.equal(pickFeaturedSet([]), null, 'empty catalogue, e.g. the database is down')
})

test('a broken set row never renders', () => {
  assert.equal(pickFeaturedSet([...cases, setRow({ kind: 'product' })]), null, 'a case with the same slug is not a set')
  assert.equal(pickFeaturedSet([...cases, setRow({ priceCents: 0 })]), null, 'no price')
  assert.equal(pickFeaturedSet([...cases, setRow({ images: [] })]), null, 'no photo')
  assert.equal(pickFeaturedSet([...cases, setRow({ images: null })]), null, 'null photos')
})

test('the separate total is left out when a case is missing or it would not be higher', () => {
  const missing = pickFeaturedSet([cases[0], cases[1], setRow()])
  assert.ok(missing)
  assert.equal(missing.separateCents, null)
  assert.equal(missing.parts.length, 2)
  const hiddenCase = pickFeaturedSet([cases[0], cases[1], caseRow(11, 'filigran', 799, { active: false }), setRow()])
  assert.equal(hiddenCase?.separateCents, null)
  const noRefs = pickFeaturedSet([...cases, setRow({ setItems: null })])
  assert.equal(noRefs?.separateCents, null)
  const pricey = pickFeaturedSet([...cases, setRow({ priceCents: 2497 })])
  assert.equal(pricey?.separateCents, null)
})

test('prices go through the shop currency, case by case', () => {
  const usd = (eur: number) => Math.round(eur * 1.1)
  const view = pickFeaturedSet([...cases, setRow()], usd)
  assert.equal(view?.priceCents, usd(1999))
  assert.equal(view?.separateCents, usd(799) + usd(899) + usd(799))
})
