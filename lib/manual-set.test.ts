import assert from 'node:assert/strict'
import test from 'node:test'
import { buildManualSet, parsePicks, pickedVariantIndex, setRefColourMissing, sizeMixOf, type SetCase } from './manual-set.ts'

const tiger: SetCase = {
  id: 11, slug: 'tiger', nameHr: 'Tiger', kind: 'product', fits: 'BIC J5', priceCents: 799, costCents: 55,
  images: ['/tiger.jpg'], euResponsible: 'Obrt, Knin',
  variants: [{ hr: 'Crna' }, { hr: 'Zlatna', image: '/tiger-gold.jpg' }],
}
const lattice: SetCase = {
  id: 12, slug: 'lattice', nameHr: 'Lattice', kind: 'product', fits: 'BIC J6', priceCents: 999, costCents: 71,
  images: ['/lattice.jpg'], variants: [{ hr: 'Srebrna' }],
}
const plain: SetCase = { id: 13, slug: 'plain', nameHr: 'Plain', kind: 'product', fits: '', priceCents: 500, costCents: null, images: [], variants: [] }
const trio: SetCase = { ...plain, id: 20, slug: 'set-trio', kind: 'set' }

test('picks parse from the form and reject junk', () => {
  assert.deepEqual(parsePicks('[{"productId":11,"colour":"Crna"},{"productId":"12"}]'), [{ productId: 11, colour: 'Crna' }, { productId: 12, colour: '' }])
  assert.equal(parsePicks('nope'), null)
  assert.equal(parsePicks('[{"productId":0}]'), null)
  assert.equal(parsePicks('{"productId":1}'), null)
})

test('a manual set keeps colours, sizes, photos, cost and the responsible person', () => {
  const r = buildManualSet([{ productId: 11, colour: 'Zlatna' }, { productId: 11, colour: 'Crna' }, { productId: 12, colour: '' }], [tiger, lattice])
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.deepEqual(r.set.items, [
    { productId: 11, slug: 'tiger', colour: 'Zlatna' },
    { productId: 11, slug: 'tiger', colour: 'Crna' },
    { productId: 12, slug: 'lattice', colour: 'Srebrna' },
  ])
  assert.equal(r.set.sizeMix, '2× BIC J5, 1× BIC J6')
  assert.equal(r.set.descHr, 'U setu: Tiger (zlatna), Tiger (crna), Lattice (srebrna).')
  assert.deepEqual(r.set.images, ['/tiger-gold.jpg', '/tiger.jpg', '/lattice.jpg'])
  assert.equal(r.set.costCents, 181)
  assert.equal(r.set.separateCents, 2597)
  assert.equal(r.set.euResponsible, 'Obrt, Knin')
})

test('a manual set needs a colour for cases with colours and a valid count', () => {
  assert.equal(buildManualSet([{ productId: 11, colour: '' }, { productId: 12, colour: '' }], [tiger, lattice]).ok, false)
  assert.equal(buildManualSet([{ productId: 11, colour: 'Plava' }, { productId: 12, colour: '' }], [tiger, lattice]).ok, false)
  assert.equal(buildManualSet([{ productId: 12, colour: '' }], [lattice]).ok, false)
  assert.equal(buildManualSet(Array.from({ length: 11 }, () => ({ productId: 12, colour: '' })), [lattice]).ok, false)
  assert.equal(buildManualSet([{ productId: 12, colour: '' }, { productId: 20, colour: '' }], [lattice, trio]).ok, false)
  assert.equal(buildManualSet([{ productId: 12, colour: '' }, { productId: 99, colour: '' }], [lattice]).ok, false)
})

test('unknown cost leaves the set cost empty', () => {
  const r = buildManualSet([{ productId: 12, colour: '' }, { productId: 13, colour: '' }], [lattice, plain])
  assert.equal(r.ok && r.set.costCents, null)
  assert.equal(r.ok && r.set.sizeMix, '1× BIC J6')
})

test('colours are matched by name, not position', () => {
  assert.equal(pickedVariantIndex(tiger.variants, { colour: 'Zlatna' }), 1)
  assert.equal(pickedVariantIndex(tiger.variants, {}), -1)
  assert.equal(pickedVariantIndex(lattice.variants, {}), 0)
  assert.equal(setRefColourMissing(tiger.variants, {}), true)
  assert.equal(setRefColourMissing(tiger.variants, { colour: 'Plava' }), true)
  assert.equal(setRefColourMissing(lattice.variants, {}), false)
  assert.equal(setRefColourMissing([], {}), false)
  assert.equal(sizeMixOf(['BIC J5', ' ', 'BIC J5']), '2× BIC J5')
})
