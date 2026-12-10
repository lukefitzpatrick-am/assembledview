import type { NextFetchEvent, NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { auth0 } from './lib/auth0';
import { FINANCE_TAB_TO_SECTION_PATH } from './lib/finance/sections/nav';
import { getUserClientSlugs, getUserRoles } from './lib/rbac';
import { resolveClientPageFence } from './lib/auth/clientPathFence';
import {
  decideViewAsGate,
  readViewAsMarker,
  viewAsClearCookies,
  VIEW_AS_COOKIE,
  VIEW_AS_HINT_COOKIE,
} from './lib/auth/viewAs';
import { CSP_REPORT_PATH } from './lib/security/cspReport';
import { applySecurityHeaders } from './lib/security/headers';
import { featureEnvValue } from './lib/features/registry';
import { isScreenLinkPath } from './lib/screen/paths';

const STATIC_PATHS = ['/favicon.ico', '/robots.txt', '/sitemap.xml'];
const PUBLIC_PATHS = ['/', '/forbidden', '/privacy', '/data-deletion'];
const DEBUG_AUTH_ENABLED = process.env.NEXT_PUBLIC_DEBUG_AUTH === 'true';

const normalizePath = (p: string) => (p !== '/' && p.endsWith('/') ? p.slice(0, -1) : p);

/** Whole-segment prefix: `/api/auth` covers `/api/auth/x`, never `/api/authors`. */
const isUnder = (p: string, prefix: string) => p === prefix || p.startsWith(`${prefix}/`);

// C-310: the screenshot provider loads the signed creative frame with no session.
// The route refuses a missing, bad or expired signature before any read.
const SIGNED_FRAME_PATH = /^\/api\/creative-assets\/[1-9]\d*\/frame$/;

function isSignedFrameRequest(request: NextRequest, pathname: string): boolean {
  const params = request.nextUrl.searchParams;
  return (
    request.method === 'GET' &&
    SIGNED_FRAME_PATH.test(pathname) &&
    params.has('exp') &&
    params.has('sig')
  );
}

function isFinanceSectionsApiPath(pathname: string): boolean {
  return pathname === '/api/finance/sections' || pathname.startsWith('/api/finance/sections/');
}

function clearViewAsCookies(response: NextResponse): NextResponse {
  for (const cookie of viewAsClearCookies()) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  return response;
}

/**
 * Client view (view-as) gate. Runs after the session is read: the session is
 * the overlay client user while a view is active, else the raw session.
 * Blocked writes are logged and, when the runtime gives us `waitUntil`, sent
 * to `/api/view-as/audit` (fire and forget, never blocks the 403).
 */
function viewAsGateResponse(
  request: NextRequest,
  pathname: string,
  isApiRoute: boolean,
  session: Awaited<ReturnType<typeof auth0.getSession>>,
  event?: NextFetchEvent
): NextResponse | null {
  const marker = readViewAsMarker(session?.user);
  const decision = decideViewAsGate({
    method: request.method,
    pathname,
    isApi: isApiRoute,
    viewAsActive: marker != null,
    viewAsCookiePresent: request.cookies.has(VIEW_AS_COOKIE),
    hintPresent: request.cookies.has(VIEW_AS_HINT_COOKIE),
    rawIsAdmin: marker == null && getUserRoles(session?.user).includes('admin'),
  });
  if (decision.kind === 'pass') return null;
  if (decision.kind === 'block_write') {
    console.warn('[view-as] blocked', { method: request.method, path: pathname, slug: marker?.slug });
    if (event && typeof event.waitUntil === 'function') {
      const auditUrl = new URL('/api/view-as/audit', request.url);
      event.waitUntil(
        fetch(auditUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: request.headers.get('cookie') ?? '' },
          body: JSON.stringify({ path: pathname, method: request.method }),
        }).then(
          () => undefined,
          () => undefined
        )
      );
    }
    return NextResponse.json(
      { error: 'read_only_view_as', message: 'Client view is read-only. Exit client view to make changes.' },
      { status: 403 }
    );
  }
  // ended: the client view is over (expired, switched off or not valid).
  if (isApiRoute) {
    return NextResponse.json({ error: 'view_as_ended' }, { status: 409 });
  }
  return NextResponse.redirect(new URL('/view-as/ended', request.url));
}

export async function middleware(request: NextRequest, event?: NextFetchEvent) {
  // Copied before Auth0 runs: the page gets the request headers it got before (S27).
  const forwarded = new Headers(request.headers);
  return applySecurityHeaders(request, forwarded, await authGate(request, event));
}

async function authGate(request: NextRequest, event?: NextFetchEvent): Promise<NextResponse> {
  // Run Auth0 middleware first so sessions/cookies continue to roll
  const authResponse = await auth0.middleware(request);
  const continueResponse = authResponse ?? NextResponse.next();

  const pathname = normalizePath(request.nextUrl.pathname);
  const isApiRoute = pathname.startsWith('/api');
  const isAuthApi = isUnder(pathname, '/api/auth');

  // Signing out always ends a client view.
  if (pathname === '/auth/logout') {
    return clearViewAsCookies(continueResponse);
  }

  if (
    isUnder(pathname, '/_next') ||
    isUnder(pathname, '/auth') ||
    isAuthApi ||
    isUnder(pathname, '/api/cron') ||
    // Browsers send violation reports without a session; the route rate-limits and logs only.
    // Open only while the policy is sent: switched off, it is gated like any API route.
    (pathname === CSP_REPORT_PATH && featureEnvValue('security_headers')) ||
    isSignedFrameRequest(request, pathname) ||
    STATIC_PATHS.includes(pathname)
  ) {
    return continueResponse;
  }

  if (pathname !== '/' && PUBLIC_PATHS.includes(pathname)) {
    return continueResponse;
  }

  if (isScreenLinkPath(pathname)) {
    return continueResponse;
  }

  const session = await auth0.getSession(request);

  const viewAsResponse = session ? viewAsGateResponse(request, pathname, isApiRoute, session, event) : null;
  if (viewAsResponse) return viewAsResponse;

  // API routes (except /api/auth) return JSON on missing auth
  if (isApiRoute) {
    // NOTE: Middleware enforces authentication and a recognised role for /api routes.
    // Tenant isolation must be enforced in API handlers (recommended),
    // or by introducing a scoped API route structure (e.g. /api/client/*).
    if (!session) {
      return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
    }

    const roles = getUserRoles(session.user);
    const isClient = roles.includes('client');
    const slugs = getUserClientSlugs(session.user);

    if (isClient && slugs.length === 0) {
      return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
    }

    // Every login has a role: a session with neither admin nor client is refused (no staff lack one).
    if (!isClient && !roles.includes('admin')) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }

    // Finance sections API namespace — admin-only, fail-closed (even before endpoints exist).
    if (isFinanceSectionsApiPath(pathname)) {
      if (!roles.includes('admin')) {
        return NextResponse.json({ error: 'forbidden' }, { status: 403 });
      }
    }

    return continueResponse;
  }

  // Allow unauthenticated access to root (landing), but redirect client users later
  if (pathname === '/' && !session) {
    return continueResponse;
  }

  // Non-API routes must have a session from here down
  if (!session) {
    const returnTo = request.nextUrl.pathname + request.nextUrl.search;
    const loginUrl = new URL(
      `/auth/login?returnTo=${encodeURIComponent(returnTo)}`,
      request.url
    );
    return NextResponse.redirect(loginUrl);
  }

  const roles = getUserRoles(session.user);
  const isClient = roles.includes('client');
  const isAdmin = roles.includes('admin');
  const slugs = getUserClientSlugs(session.user);
  const clientSlug = slugs[0] ?? null;
  let redirectTarget: string | null = null;
  let reason: string | null = null;

  // Client users: redirect home + enforce tenant dashboard slug.
  // IMPORTANT: This must run BEFORE any unauthorized redirects so that
  // clients never get sent to /unauthorized for "/" or "/dashboard".
  if (isClient) {
    const fence = resolveClientPageFence(pathname, slugs);
    redirectTarget = fence.redirectTarget;
    reason = fence.reason;
  }

  if (DEBUG_AUTH_ENABLED) {
    console.log('[middleware auth debug]', {
      path: pathname,
      isClient,
      redirectTarget,
      reason,
      clientSlug,
      clientSlugs: slugs,
      roles,
      isAdmin,
    });
  }

  // Fail closed: removed/unknown roles (e.g. legacy "manager") resolve to no
  // recognised role — not admin. Block staff surfaces; allow escape hatches.
  if (!redirectTarget && !isClient && !isAdmin) {
    if (
      pathname !== '/unauthorized' &&
      pathname !== '/forbidden' &&
      pathname !== '/knowledge' &&
      !pathname.startsWith('/knowledge/')
    ) {
      redirectTarget = '/unauthorized';
      reason = 'unrecognised-role';
    }
  }

  if (redirectTarget) {
    return NextResponse.redirect(new URL(redirectTarget, request.url));
  }

  // Finance sections IA (FN7 / FIN-1). Tab deep-links → section paths;
  // bare /finance → Clients billing (/finance/invoicing). Overview home retired.
  if (isAdmin && pathname === '/finance') {
    const tab = request.nextUrl.searchParams.get('tab');
    if (tab) {
      const dest = FINANCE_TAB_TO_SECTION_PATH[tab];
      if (dest) {
        const url = new URL(dest, request.url);
        // Preserve non-tab query (e.g. fmode) when present.
        for (const [k, v] of request.nextUrl.searchParams.entries()) {
          if (k === 'tab') continue;
          url.searchParams.set(k, v);
        }
        return NextResponse.redirect(url);
      }
    }
    const url = new URL('/finance/invoicing', request.url);
    for (const [k, v] of request.nextUrl.searchParams.entries()) {
      if (k === 'tab') continue;
      url.searchParams.set(k, v);
    }
    return NextResponse.redirect(url);
  }

  // Recognised staff (admin) can proceed.
  return continueResponse;
}

export const config = {
  matcher: [
    // Skip only real static assets: the Next paths, the public/ folders (brand/, mockups/)
    // and a file with a static extension at the root, never one deeper (C-441, C-451).
    '/((?!_next/|favicon\\.ico$|robots\\.txt$|sitemap\\.xml$|static/|assets/|brand/|mockups/|[^/]+\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|map|woff2?|ttf|eot)$).*)',
  ],
};