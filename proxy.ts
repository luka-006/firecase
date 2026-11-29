import { NextResponse, type NextRequest } from 'next/server'
import { isEnPublicSegment, toInternal } from '@/lib/routes'
import { MARKET_COOKIE, US_SEGMENT, pickMarket } from '@/lib/market'

// Hrvatski je na "/", engleski na "/en". Javni (lokalizirani) URL-ovi prepisuju se na app/[locale]/...
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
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
  // English pages for the US market render from the "us" segment (dollars, US delivery).
  if (url.pathname === '/en' || url.pathname.startsWith('/en/')) {
    const market = pickMarket(req.cookies.get(MARKET_COOKIE)?.value, req.headers.get('x-vercel-ip-country'))
    if (market === 'us') url.pathname = `/${US_SEGMENT}${url.pathname.slice(3)}`
  }
  return NextResponse.rewrite(url)
}

export const config = {
  matcher: ['/((?!api|admin|staff|_next|.*\\..*).*)'],
}
