import Link from 'next/link'
import { requireAdmin } from '@/lib/auth'
import { composerCases } from '@/lib/composer-cases'
import { SET_ADMIN_HREF, SET_ENTITY_LABEL } from '@/lib/setovi'
import { DbError } from '@/components/admin/DbError'
import { SetComposer } from '@/components/admin/SetComposer'

export const dynamic = 'force-dynamic'

export default async function NewSetPage() {
  await requireAdmin()
  try {
    const cases = await composerCases()
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={SET_ADMIN_HREF} className="text-sm text-mute hover:text-bone">← {SET_ENTITY_LABEL}</Link>
          <h1 className="h-display text-2xl">Novi set</h1>
        </div>
        <SetComposer mode="create" cases={cases} />
      </div>
    )
  } catch (e) {
    return <DbError error={e} />
  }
}
