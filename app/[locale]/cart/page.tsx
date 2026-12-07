import { pageLocale } from '@/lib/routes'
import type { Metadata } from 'next'
import { CartView } from '@/components/CartView'
import { getSettings } from '@/lib/settings'
import { getWarehouseInfo } from '@/lib/warehouse-db'

export const metadata: Metadata = { title: 'Košarica · Cart', robots: { index: false } }

export default async function CartPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = pageLocale((await params).locale)
  const [s, warehouse] = await Promise.all([getSettings(), getWarehouseInfo()])
  const times = locale === 'en' ? { fast: s.deliveryStockEn, slow: s.deliveryEn } : { fast: s.deliveryStockHr, slow: s.deliveryHr }
  return <CartView locale={locale} warehouse={warehouse} times={times} />
}
