import { NextResponse, type NextRequest } from 'next/server'
import { hrefFromInternal, isEnPublicSegment, toInternal } from '@/lib/routes'
import { LANG_COOKIE, sendToEnglish } from '@/lib/lang-redirect'
import { MARKET_COOKIE, US_SEGMENT, pickMarket } from '@/lib/market'

// Hrvatski je na "/", engleski na "/en". Javni (lokalizirani) URL-ovi prepisuju se na app/[locale]/...
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  // `next dev` runs proxy again on an internal rewrite. The follow-up must not
  // be redirected or rewritten a second time, or / and /en loop.
  const internal = pathname === '/hr' || pathname.startsWith('/hr/') || pathname === '/en' || pathname.startsWith('/en/') || pathname === `/${US_SEGMENT}` || pathname.startsWith(`/${US_SEGMENT}/`)
  if (req.headers.get('x-fc-rewritten') === '1' && internal) return NextResponse.next()
  // /us/... is internal only; the public English address is /en/...
  if (pathname === `/${US_SEGMENT}` || pathname.startsWith(`/${US_SEGMENT}/`)) {
    const url = req.nextUrl.clone()
    url.pathname = `/en${pathname.slice(US_SEGMENT.length + 1)}`
    return NextResponse.redirect(url, 308)
  }
  if (pathname === '/hr' || pathname.startsWith('/hr/')) {
    const url = req.nextUrl.clone()
    url.pathname = pathname.slice(3) || '/'
    return NextResponse.redirect(url, 308)
  }
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length > 0 && parts[0] !== 'en' && isEnPublicSegment(parts[0])) {
    const url = req.nextUrl.clone()
    url.pathname = `/en/${parts.join('/')}`
    return NextResponse.redirect(url, 308)
  }
  const url = req.nextUrl.clone()
  url.pathname = toInternal(pathname)
  // Visitors outside HR/BA/RS/ME who open a Croatian page from outside the site get the English page.
  // Email links (order, review, new password) and the contest rules stay Croatian.
  const hrPage = url.pathname === '/hr' || url.pathname.startsWith('/hr/')
  const keepHr = /^\/hr\/(order|review|reset-password|natjecaj)(\/|$)/.test(url.pathname)
  if (hrPage && !keepHr && sendToEnglish({
    method: req.method,
    country: req.headers.get('x-vercel-ip-country'),
    langCookie: req.cookies.get(LANG_COOKIE)?.value,
    userAgent: req.headers.get('user-agent'),
    referer: req.headers.get('referer'),
    host: req.headers.get('host'),
    nextInternal: req.headers.has('rsc') || req.headers.has('next-router-prefetch') || req.headers.has('next-action'),
  })) {
    const to = req.nextUrl.clone()
    to.pathname = hrefFromInternal(url.pathname, 'en')
    return NextResponse.redirect(to, 307)
  }
  // English pages for the US market render from the "us" segment (dollars, US delivery).
  if (url.pathname === '/en' || url.pathname.startsWith('/en/')) {
    const market = pickMarket(req.cookies.get(MARKET_COOKIE)?.value, req.headers.get('x-vercel-ip-country'))
    if (market === 'us') url.pathname = `/${US_SEGMENT}${url.pathname.slice(3)}`
  }
  const headers = new Headers(req.headers)
  headers.set('x-fc-rewritten', '1')
  return NextResponse.rewrite(url, { request: { headers } })
}

export const config = {
  matcher: ['/((?!api|admin|staff|_next|.*\\..*).*)'],
}
