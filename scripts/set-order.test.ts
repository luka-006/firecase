import assert from 'node:assert/strict'
import test from 'node:test'
import { componentSnapshots, supplierViewLines } from '../lib/set-order'
import type { OrderItem, Product } from '../lib/types'

function product(patch: Partial<Product> & Pick<Product, 'id'>): Product {
  return {
    slug: 'zephyr',
    nameHr: 'Zephyr',
    nameEn: '',
    shortHr: '',
    shortEn: '',
    descHr: '',
    descEn: '',
    priceCents: 1490,
    compareCents: null,
    images: ['/zephyr.jpg'],
    variants: [],
    fits: '',
    stock: null,
    active: true,
    featured: false,
    sort: 0,
    sku: '',
    materialHr: '',
    materialEn: '',
    manufacturer: '',
    euResponsible: '',
    safetyHr: '',
    safetyEn: '',
    supplierUrl: 'https://example.com/zephyr',
    costCents: 400,
    ...patch,
  }
}

test('ordering a set snapshots each included case', () => {
  const snap = componentSnapshots(
    [{ productId: 2, slug: 'noir' }, { productId: 4, slug: 'ash' }],
    [
      product({ id: 2, slug: 'noir', nameHr: 'Noir', supplierUrl: 'https://example.com/noir', variants: [{ hr: 'J6', en: 'J6', sup: 'black' }] }),
      product({ id: 4, slug: 'ash', nameHr: 'Ash', stock: 0 }),
    ],
    'hr',
  )
  assert.equal(snap.ok, false)

  const ok = componentSnapshots(
    [{ productId: 2, slug: 'noir' }],
    [product({ id: 2, slug: 'noir', nameHr: 'Noir', supplierUrl: 'https://example.com/noir', variants: [{ hr: 'J6', en: 'J6', sup: 'black' }] })],
    'hr',
  )
  assert.equal(ok.ok, true)
  if (!ok.ok) return
  assert.equal(ok.components[0]?.supplierOption, 'black')
  assert.equal(ok.components[0]?.variant, 'J6')
})

test('supplier lines for a set are the included cases', () => {
  const set: OrderItem = {
    productId: 9,
    slug: 'set-trio',
    name: 'Set Trio',
    variant: '',
    qty: 2,
    unitCents: 3990,
    components: [
      { productId: 2, slug: 'noir', name: 'Noir', qty: 1, unitCents: 1490, supplierUrl: 'https://example.com/noir', costCents: 400 },
      { productId: 3, slug: 'zephyr', name: 'Zephyr', qty: 1, unitCents: 1590, supplierUrl: '', costCents: 500 },
    ],
  }
  const single: OrderItem = {
    productId: 8,
    slug: 'solo',
    name: 'Solo',
    variant: '',
    qty: 1,
    unitCents: 1400,
    supplierUrl: 'https://example.com/solo',
    costCents: 300,
  }
  const lines = supplierViewLines([set, single], [
    { id: 3, supplierUrl: 'https://example.com/zephyr', variants: [], costCents: 500 },
  ])
  assert.equal(lines.length, 3)
  assert.equal(lines[0]?.name, 'Set Trio: Noir')
  assert.equal(lines[0]?.qty, 2)
  assert.equal(lines[0]?.url, 'https://example.com/noir')
  assert.equal(lines[1]?.url, 'https://example.com/zephyr')
  assert.equal(lines[1]?.qty, 2)
  assert.equal(lines[2]?.name, 'Solo')
  assert.equal(lines[2]?.url, 'https://example.com/solo')
})

test('a set item with a colour orders that colour', () => {
  const tiger = product({
    id: 11, slug: 'tiger', nameHr: 'Tiger',
    variants: [
      { hr: 'Crna', en: 'Black', sup: 'black' },
      { hr: 'Zlatna', en: 'Gold', sup: 'gold', image: '/tiger-gold.jpg' },
    ],
  })
  const snap = componentSnapshots([{ productId: 11, slug: 'tiger', colour: 'Zlatna' }], [tiger], 'hr')
  assert.equal(snap.ok, true)
  if (!snap.ok) return
  assert.equal(snap.components[0].variant, 'Zlatna')
  assert.equal(snap.components[0].variantIndex, 1)
  assert.equal(snap.components[0].supplierOption, 'gold')
  assert.equal(snap.components[0].image, '/tiger-gold.jpg')
})

test('a set whose picked colour is gone or sold out cannot be ordered', () => {
  const tiger = product({
    id: 11, slug: 'tiger',
    variants: [{ hr: 'Crna', en: 'Black' }, { hr: 'Zlatna', en: 'Gold', stock: 0 }],
  })
  assert.equal(componentSnapshots([{ productId: 11, slug: 'tiger', colour: 'Plava' }], [tiger], 'hr').ok, false)
  assert.equal(componentSnapshots([{ productId: 11, slug: 'tiger', colour: 'Zlatna' }], [tiger], 'hr').ok, false)
  assert.equal(componentSnapshots([{ productId: 11, slug: 'tiger', colour: 'Crna' }], [tiger], 'hr').ok, true)
})

test('an older set item without a colour still orders as before', () => {
  const tiger = product({ id: 11, slug: 'tiger', variants: [{ hr: 'Crna', en: 'Black' }, { hr: 'Zlatna', en: 'Gold' }] })
  const snap = componentSnapshots([{ productId: 11, slug: 'tiger' }], [tiger], 'hr')
  assert.equal(snap.ok, true)
  if (!snap.ok) return
  assert.equal(snap.components[0].variant, '')
  assert.equal(snap.components[0].variantIndex, undefined)
})
