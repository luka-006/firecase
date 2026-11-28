import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planFieldChanges, supplyVariants, type FieldsRow } from './staff-product-fields.ts'

const rows: FieldsRow[] = [
  {
    id: 1, slug: 'tiger', priceCents: 799, compareCents: null, supplierUrl: 'https://www.aliexpress.com/item/1.html', costCents: 710, euResponsible: 'Old rep',
    variants: [
      { hr: 'Zlatna', en: 'Gold', sup: 'Gold', supplierSku: '123', image: 'a.png' },
      { hr: 'Crna', en: 'Black', sup: 'Black' },
    ],
  },
  { id: 2, slug: 'set-trio-j5', priceCents: 2299, compareCents: null, supplierUrl: '', costCents: null, euResponsible: '', variants: [] },
]

test('old price, link, cost and EU person change together, with the old values kept for undo', () => {
  const plan = planFieldChanges(rows, [{ slug: 'tiger', compareCents: 1299, supplierUrl: 'https://detail.1688.com/offer/9.html', costCents: 55, euResponsible: ' KASALO DIGITAL ' }])
  assert.equal(plan.ok, true)
  if (!plan.ok) return
  assert.deepEqual(plan.changes[0].set, { compareCents: 1299, supplierUrl: 'https://detail.1688.com/offer/9.html', costCents: 55, euResponsible: 'KASALO DIGITAL' })
  assert.deepEqual(plan.changes[0].before, { compareCents: null, supplierUrl: 'https://www.aliexpress.com/item/1.html', costCents: 710, euResponsible: 'Old rep' })
})

test('the old price must be above the current price, or empty to remove it', () => {
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', compareCents: 799 }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', compareCents: 12.5 }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', compareCents: null }]).ok, true)
})

test('supplier options replace the old ones colour by colour and drop the old SKU', () => {
  const v = supplyVariants(rows[0].variants, [{ sup: 'Gold wire ' }, { sup: 'Black brushed', supplierNote: 'check colour' }])
  assert.deepEqual(v, [
    { hr: 'Zlatna', en: 'Gold', sup: 'Gold wire', image: 'a.png' },
    { hr: 'Crna', en: 'Black', sup: 'Black brushed', supplierNote: 'check colour' },
  ])
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', variantSupply: [{ sup: 'only one' }] }]).ok, false)
})

test('unknown, repeated, empty or bad items are refused', () => {
  assert.equal(planFieldChanges(rows, []).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'nope', costCents: 1 }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', costCents: 1 }, { slug: 'tiger', costCents: 2 }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger' }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'tiger', supplierUrl: 'ftp://x' }]).ok, false)
  assert.equal(planFieldChanges(rows, [{ slug: 'set-trio-j5', compareCents: 3299 }]).ok, true)
})
