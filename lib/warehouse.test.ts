import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allocate,
  cartDelivery,
  cartUnits,
  EMPTY_WAREHOUSE,
  lineCoverage,
  lineSource,
  orderUnits,
  pieceInStock,
  variantHr,
  warehouseActive,
  wkey,
  type WarehouseInfo,
} from './warehouse.ts'
import { DICT } from './dict.ts'

const STRIDER = 10
const ARES = 11
const PLAIN = 12
const SET = 20
const variants: Record<number, { hr: string; en: string }[]> = {
  [STRIDER]: [{ hr: 'Srebrna', en: 'Silver' }, { hr: 'Zlatna', en: 'Gold' }],
  [ARES]: [{ hr: 'Bronca', en: 'Bronze' }],
  [PLAIN]: [],
}

const cart = (id: number, vi: number, qty = 1, extra: Record<string, unknown> = {}) => ({
  id, vi, qty, variantHr: vi >= 0 ? variants[id]?.[vi]?.hr ?? '' : '', ...extra,
})

test('nothing in stock anywhere: the shop shows nothing new', () => {
  assert.equal(warehouseActive({}), false)
  assert.equal(warehouseActive({ [wkey(STRIDER, 'Srebrna')]: 0 }), false)
  assert.deepEqual(cartDelivery([cart(STRIDER, 0)], EMPTY_WAREHOUSE), { kind: 'none' })
  assert.deepEqual(cartDelivery([], { stock: { [wkey(STRIDER, 'Srebrna')]: 2 }, sets: {} }), { kind: 'none' })
})

test('allocate never takes more than there is and goes line by line', () => {
  const stock = { [wkey(STRIDER, 'Srebrna')]: 3 }
  const { lines, left } = allocate([
    { item: 0, productId: STRIDER, variant: 'Srebrna', qty: 2 },
    { item: 1, productId: STRIDER, variant: 'Srebrna', qty: 2 },
    { item: 2, productId: STRIDER, variant: 'Zlatna', qty: 1 },
  ], stock)
  assert.deepEqual(lines.map((l) => l.taken), [2, 1, 0])
  assert.equal(left[wkey(STRIDER, 'Srebrna')], 0)
  assert.equal(stock[wkey(STRIDER, 'Srebrna')], 3, 'input stays untouched')
})

test('engraved lines never come from the warehouse', () => {
  const { lines } = allocate([{ item: 0, productId: STRIDER, variant: 'Srebrna', qty: 1, noStock: true }], { [wkey(STRIDER, 'Srebrna')]: 5 })
  assert.equal(lines[0].taken, 0)
})

test('order lines resolve the Croatian colour from the index or the English name', () => {
  assert.equal(variantHr(variants[STRIDER], { variant: 'Gold', variantIndex: 1 }), 'Zlatna')
  assert.equal(variantHr(variants[STRIDER], { variant: 'Gold' }), 'Zlatna')
  assert.equal(variantHr([], { variant: '' }), '')
  const units = orderUnits([
    { productId: STRIDER, qty: 2, variant: 'Silver', variantIndex: 0 },
    { productId: SET, qty: 1, variant: '', components: [{ productId: ARES, qty: 1, variant: 'Bronze', variantIndex: 0 }, { productId: STRIDER, qty: 2, variant: 'Zlatna' }] },
    { productId: PLAIN, qty: 1, engraving: 'LUKA' },
  ], (id) => variants[id])
  assert.deepEqual(units, [
    { item: 0, productId: STRIDER, variant: 'Srebrna', qty: 2, noStock: false },
    { item: 1, productId: ARES, variant: 'Bronca', qty: 1, noStock: false },
    { item: 1, productId: STRIDER, variant: 'Zlatna', qty: 2, noStock: false },
    { item: 2, productId: PLAIN, variant: '', qty: 1, noStock: true },
  ])
})

test('cart units: built sets by parts, fixed sets by their cases, single cases by colour', () => {
  const sets: WarehouseInfo['sets'] = { [SET]: [{ productId: ARES, variant: 'Bronca' }, { productId: PLAIN, variant: '' }] }
  const units = cartUnits([
    cart(STRIDER, 1, 2),
    cart(SET, -1, 1),
    { id: 0, vi: -1, qty: 1, variantHr: '', parts: [{ id: STRIDER, vi: 0, variantHr: 'Srebrna' }, { id: PLAIN, vi: -1, variantHr: '' }] },
  ], sets)
  assert.deepEqual(units.map((u) => [u.item, u.productId, u.variant, u.qty]), [
    [0, STRIDER, 'Zlatna', 2],
    [1, ARES, 'Bronca', 1],
    [1, PLAIN, '', 1],
    [2, STRIDER, 'Srebrna', 1],
    [2, PLAIN, '', 1],
  ])
})

test('cart delivery: fast, slow, and mixed with the slow lines named', () => {
  const info: WarehouseInfo = { stock: { [wkey(STRIDER, 'Srebrna')]: 1, [wkey(PLAIN)]: 4 }, sets: {} }
  assert.deepEqual(cartDelivery([cart(STRIDER, 0), cart(PLAIN, -1, 3)], info), { kind: 'fast' })
  assert.deepEqual(cartDelivery([cart(ARES, 0)], info), { kind: 'slow' })
  assert.deepEqual(cartDelivery([cart(ARES, 0), cart(STRIDER, 0)], info), { kind: 'mixed', slow: [0] })
  // Two pieces of a colour with one in stock: that line ships from abroad.
  assert.deepEqual(cartDelivery([cart(PLAIN, -1), cart(STRIDER, 0, 2)], info), { kind: 'mixed', slow: [1] })
  // The same colour on two lines shares the stock: the second line is slow.
  assert.deepEqual(cartDelivery([cart(STRIDER, 0), cart(STRIDER, 0)], info), { kind: 'mixed', slow: [1] })
  // An engraved case is made by the supplier, even when the colour is in stock.
  assert.deepEqual(cartDelivery([cart(PLAIN, -1, 1, { engraving: 'LUKA' })], info), { kind: 'slow' })
})

test('a set is fast only when every case inside is in stock', () => {
  const stock = { [wkey(ARES, 'Bronca')]: 1 }
  assert.equal(pieceInStock(stock, [{ productId: ARES, variant: 'Bronca' }]), true)
  assert.equal(pieceInStock(stock, [{ productId: ARES, variant: 'Bronca' }, { productId: PLAIN, variant: '' }]), false)
  assert.equal(pieceInStock(stock, []), false)
  const info: WarehouseInfo = { stock, sets: { [SET]: [{ productId: ARES, variant: 'Bronca' }, { productId: PLAIN, variant: '' }] } }
  assert.deepEqual(cartDelivery([cart(SET, -1)], info), { kind: 'slow' })
})

test('admin line source from the saved warehouse lines', () => {
  const cover = lineCoverage([
    { item: 0, productId: STRIDER, variant: 'Srebrna', need: 2, taken: 2 },
    { item: 1, productId: ARES, variant: 'Bronca', need: 1, taken: 0 },
    { item: 2, productId: ARES, variant: 'Bronca', need: 1, taken: 1 },
    { item: 2, productId: PLAIN, variant: '', need: 1, taken: 0 },
  ], 3)
  assert.deepEqual(cover.map(lineSource), ['stock', 'china', 'partial'])
  assert.deepEqual(cover[2], { need: 2, taken: 1 })
})

test('checkout notice wording, Croatian with vi and English, no em dashes', () => {
  const hr = DICT.hr.shipsFromAbroad(1, '8–16 dana', 'Strider (Srebrna)')
  assert.equal(hr, 'Ovu futrolu šaljemo iz inozemstva, rok dostave 8–16 dana: Strider (Srebrna).')
  assert.equal(DICT.hr.shipsFromAbroad(2, '8–16 dana', 'Ares (Bronca), Tiger'), 'Ove futrole šaljemo iz inozemstva, rok dostave 8–16 dana: Ares (Bronca), Tiger.')
  assert.equal(DICT.hr.restFromCroatia('1 do 5 dana'), 'Ostale šaljemo iz Hrvatske, rok dostave 1 do 5 dana.')
  assert.equal(DICT.en.shipsFromAbroad(3, '8–16 days', 'Ares'), 'These cases ship from abroad, delivery 8–16 days: Ares.')
  assert.equal(DICT.en.restFromCroatia('1 to 5 days'), 'The rest ship from Croatia, delivery 1 to 5 days.')
  for (const s of [hr, DICT.hr.restFromCroatia('x'), DICT.en.shipsFromAbroad(1, 'x', 'y'), DICT.en.restFromCroatia('x')]) assert.ok(!s.includes('—'))
})
