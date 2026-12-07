import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { PrintButton } from '@/components/PrintButton'
import { PageHead } from '@/components/PageHead'
import { LegalToc } from '@/components/LegalToc'
import { t } from '@/lib/dict'
import { LEGAL, LEGAL_DOCS, type LegalDoc } from '@/lib/legal'
import { getSettings } from '@/lib/settings'
import { href, PAGE_SEGMENTS, type Locale, type RouteKey, pageLocale } from '@/lib/routes'
import { contactMetaDescription } from '@/lib/seo'
import { getWarehouseInfo } from '@/lib/warehouse-db'
import { warehouseActive } from '@/lib/warehouse'

export const revalidate = 300
export function generateStaticParams() {
  return PAGE_SEGMENTS.flatMap((locale) => LEGAL_DOCS.map((doc) => ({ locale, doc })))
}

type Props = { params: Promise<{ locale: string; doc: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: segment, doc } = await params
  const locale = pageLocale(segment)
  const d = LEGAL[pageLocale(locale)]?.[doc as LegalDoc]
  if (!d) return {}
  const key = doc as RouteKey
  const l = pageLocale(locale)
  return {
    title: d.title,
    description: doc === 'contact' ? contactMetaDescription(l) : undefined,
    alternates: { canonical: href(l, key), languages: { hr: href('hr', key), en: href('en', key), 'x-default': href('hr', key) } },
  }
}

export default async function LegalPage({ params }: Props) {
  const { locale: l, doc } = await params
  const locale = pageLocale(l)
  const d = LEGAL[locale]?.[doc as LegalDoc]
  if (!d) notFound()
  const [s, warehouse] = await Promise.all([getSettings(), getWarehouseInfo()])
  return (
    <>
      <PageHead eyebrow={t(locale).footerInfo} title={d.title} intro={d.intro} />
      <div className="container-x grid gap-16 pt-12 lg:grid-cols-[1fr_15rem]">
        <div>
          <div className="prose-legal">{d.body({ s, locale, stocked: warehouseActive(warehouse.stock) })}</div>
          {d.close && <p className="mt-14 max-w-xl text-[15px] leading-relaxed text-bone/80">{d.close}</p>}
          {doc === 'withdrawal' && <PrintButton label={locale === 'en' ? 'Print / save as PDF' : 'Ispiši / spremi kao PDF'} />}
        </div>
        <LegalToc label={t(locale).contents} />
      </div>
    </>
  )
}
