import { pageLocale } from '@/lib/routes'
import type { Metadata } from 'next'
import { CartView } from '@/components/CartView'
import type { Locale } from '@/lib/routes'

export const metadata: Metadata = { title: 'Košarica · Cart', robots: { index: false } }

export default async function CartPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = pageLocale((await params).locale)
  return <CartView locale={locale} />
}
