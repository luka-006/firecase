import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import postgres from 'postgres'
import { SCHEMA, databaseUrl } from './schema.mjs'
import { moveWarehouse } from './warehouse.ts'

const url = databaseUrl()

test('paid Croatian orders take warehouse pieces once, cancel before shipping puts them back', { skip: url ? false : 'DATABASE_URL unset' }, async () => {
  // Same client settings as lib/db.ts, so column names come back in camelCase.
  const sql = postgres(url, { max: 1, prepare: false, transform: postgres.camel, onnotice: () => {} })
  const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`
  const productIds: number[] = []
  const orderIds: number[] = []
  try {
    await sql.unsafe(SCHEMA)
    const [p] = await sql<{ id: number }[]>`
      insert into products (slug, name_hr, name_en, price_cents, variants)
      values (${`qa-wh-${stamp}`}, 'QA Strider', 'QA Strider', 799, ${sql.json([{ hr: 'Srebrna', en: 'Silver' }, { hr: 'Zlatna', en: 'Gold' }] as never)})
      returning id`
    productIds.push(p.id)
    await sql`insert into warehouse_stock (product_id, variant, qty) values (${p.id}, 'Srebrna', 3), (${p.id}, 'Zlatna', 0)`

    const order = async (country: string, items: unknown[]) => {
      const [row] = await sql<{ id: number }[]>`
        insert into orders (public_id, order_number, email, name, address, city, postal, country, items, subtotal_cents, shipping_cents, total_cents)
        values (${crypto.randomBytes(9).toString('hex')}, ${300000 + Math.floor(Math.random() * 600000)}, ${`qa-${stamp}@example.com`}, 'QA', 'Ulica 1', 'Knin', '22300', ${country}, ${sql.json(items as never)}, 799, 0, 799)
        returning id`
      orderIds.push(row.id)
      return row.id
    }
    const qty = async (variant: string) => (await sql<{ qty: number }[]>`select qty from warehouse_stock where product_id = ${p.id} and variant = ${variant}`)[0]?.qty

    // English order line: colour name in English plus index. 4 silver wanted, 3 in stock; gold has none.
    const a = await order('HR', [
      { productId: p.id, slug: 'qa', name: 'QA', variant: 'Silver', variantIndex: 0, qty: 4, unitCents: 799 },
      { productId: p.id, slug: 'qa', name: 'QA', variant: 'Gold', variantIndex: 1, qty: 1, unitCents: 799 },
    ])
    const taken = await sql.begin((tx) => moveWarehouse(tx, a, 'take'))
    assert.deepEqual(taken?.map((l) => [l.variant, l.need, l.taken]), [['Srebrna', 4, 3], ['Zlatna', 1, 0]])
    assert.equal(await qty('Srebrna'), 0, 'never below 0')
    const [saved] = await sql<{ warehouseLines: unknown }[]>`select warehouse_lines from orders where id = ${a}`
    assert.equal((saved.warehouseLines as unknown[]).length, 2)

    // A second take (webhook and thank-you page both firing) changes nothing.
    assert.equal(await sql.begin((tx) => moveWarehouse(tx, a, 'take')), null)
    assert.equal(await qty('Srebrna'), 0)

    // Cancelled or refunded before shipping: the pieces go back.
    await sql.begin((tx) => moveWarehouse(tx, a, 'give'))
    assert.equal(await qty('Srebrna'), 3)
    assert.equal(await sql.begin((tx) => moveWarehouse(tx, a, 'give')), null, 'give is also once')

    // Refunded after shipping: the pieces are with the customer, stock stays.
    const b = await order('HR', [{ productId: p.id, slug: 'qa', name: 'QA', variant: 'Srebrna', variantIndex: 0, qty: 1, unitCents: 799 }])
    await sql.begin((tx) => moveWarehouse(tx, b, 'take'))
    assert.equal(await qty('Srebrna'), 2)
    await sql`update orders set shipped_at = now(), status = 'shipped' where id = ${b}`
    assert.equal(await sql.begin((tx) => moveWarehouse(tx, b, 'give')), null)
    assert.equal(await qty('Srebrna'), 2)

    // Orders outside Croatia never touch the Croatian warehouse.
    const c = await order('US', [{ productId: p.id, slug: 'qa', name: 'QA', variant: 'Silver', variantIndex: 0, qty: 1, unitCents: 799 }])
    assert.equal(await sql.begin((tx) => moveWarehouse(tx, c, 'take')), null)
    assert.equal(await qty('Srebrna'), 2)
  } finally {
    if (orderIds.length) await sql`delete from orders where id in ${sql(orderIds)}`
    if (productIds.length) await sql`delete from products where id in ${sql(productIds)}`
    await sql.end()
  }
})
