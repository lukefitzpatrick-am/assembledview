import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { NextRequest, NextResponse } from 'next/server'
import { getClientDashboardData, exportDashboardData } from '@/lib/api/dashboard'
import { auth0 } from '@/lib/auth0'
import { isDashboardSlugAllowed } from '@/lib/auth/dashboardSlugAccess'
import { rangeFromDashboardSearchParams } from '@/lib/dashboard/clientDateRange'
import { getUserRoles, getUserClientSlugs } from '@/lib/rbac'
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params

    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: 'unauthorised' }, { status: 401 })
    }
    const roles = getUserRoles(session.user)
    const tenantSlugs = getUserClientSlugs(session.user)
    // AuthZ: unrestricted dashboard access is admin-only; non-admin with no slug scope fails closed (403).
    if (!isDashboardSlugAllowed({ roles, tenantSlugs, slug })) {
      if (!roles.includes('admin') && tenantSlugs.length > 0) {
        console.warn(`[dashboard] tenant mismatch: caller scoped to [${tenantSlugs.join(',')}] requested slug "${slug}"`)
      }
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const format = searchParams.get('format') as 'csv' | 'json' | null
    const range = rangeFromDashboardSearchParams({
      startDate: searchParams.get('startDate') ?? undefined,
      endDate: searchParams.get('endDate') ?? undefined,
      fy: searchParams.get('fy') ?? undefined,
    })

    if (format === 'csv' || format === 'json') {
      const data = await exportDashboardData(slug, format)
      return new NextResponse(data, {
        headers: {
          'Content-Type': format === 'csv' ? 'text/csv' : 'application/json',
          ...FILE_RESPONSE_HEADERS,
          "Content-Disposition": contentDisposition("attachment", `dashboard-${slug}.${format}`)
        }
      })
    }

    const dashboardData = await getClientDashboardData(slug, {
      rangeStartISO: range.rangeStartISO,
      rangeEndISO: range.rangeEndISO,
    })
    
    if (!dashboardData) {
      return NextResponse.json(
        { error: 'Client not found' },
        { status: 404 }
      )
    }

    return NextResponse.json(dashboardData)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load the dashboard", saved: "read" })
  }
}
