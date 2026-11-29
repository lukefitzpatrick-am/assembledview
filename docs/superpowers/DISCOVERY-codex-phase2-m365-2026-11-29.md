# Discovery: Codex phase 2, Microsoft 365 in Codex

Status: approved by Luke as recommended (decision card, 30 Nov 2026 Sydney): Mail.ReadBasic, link-only Teams, versioned key from APP_SIGNING_SECRET. Build on claude/project-thread-8i5mps.

## Build state (30 Nov 2026)

Built on `claude/project-thread-8i5mps`, behind `codex_m365` (off):

- `ca11bc7`: migration 0128, token sealing, delegated sign-in, `getGraphAccessToken(request, scopes)`, connect, callback, status and disconnect routes.
- `1569f4e`: link an email, a SharePoint or OneDrive file or a Teams message; open route; Links panel.
- `1f3697f`: Microsoft 365 button on Tasks with New task from an email.

Differences from the plan above:

- There is no separate `POST /api/codex/m365/files/resolve` route. The links POST resolves a pasted file address itself.
- The redirect URI is the host the person is using plus `/api/codex/m365/callback`, so each host (production and localhost) must be registered on the Entra app.
- Client SharePoint files link only on `cli-*` sites. Other sites are refused with a hint to use a web link.


Roadmap: https://claude.ai/artifact/Gqq7pRQWyUawSJxe7Cczhp (phase 2 of 5). Phase 1 discovery: `DISCOVERY-codex-phase1-foundation-2026-11-29.md`. Luke, 29 Nov: "Anything we can do to bring in our Microsoft 365 account into codex with SharePoint and teams emails etc will be super helpful." Clean-room as phase 1. Behind a switch that stays off until his rollout.

## Goal

A person connects their own Microsoft 365 account to Codex once. After that they can:

- link an email, a Teams message or a SharePoint or OneDrive file to a task;
- see a short preview of the linked item (only they see previews of their own mail and chats);
- turn an email into a task in two clicks.

AVA's later use of mail and files (the AVA thread) goes through the same token service, so there is one consent and one place tokens live.

## Facts (repo and live data, 29 Nov 2026)

- Three Entra apps already exist or are planned (`docs/brain/modules/m365.md`):
  - **AssembledView** (`e039b982…`): app-only, `Sites.Selected` read on client `cli-*` sites. AVA uses it (`ava_sharepoint`). Env `M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET`.
  - **assembledview-partner-ingest** (`330499d4…`): app-only `Mail.ReadWrite`, scoped by Exchange RBAC to one mailbox. Env `PARTNER_INGEST_*`. Must not share names with `M365_*` (C-116).
  - **Provisioning app:** not created. Parked.
- No delegated (per-user) Microsoft sign-in exists anywhere in the app. Login is Auth0 v4. Whether Auth0 federates to Entra is not in the repo (it reads only `AUTH0_*`).
- `codex_links` (0127) already reserves `m365_mail`, `m365_message` and `m365_file` with a required `owner_email` (CHECK), and the phase 1 parser refuses them.
- `lib/security/signingSecret.ts` derives per-purpose keys from `APP_SIGNING_SECRET` (`assembledview/signing/v1/<purpose>`). It derives signing keys today, not encryption keys.
- Codex is staff-only: `CODEX_SHADOW_ROLES = ["admin"]`. Feature switches are global (one row per key, `feature_switches`), not per user.
- Migration numbers 0128 and 0129 are Codex's.

## Scope

1. **Connect Microsoft 365 (P2-1).**
   - A Connect button in a new Tasks settings panel runs Microsoft sign-in for the current Codex user (authorization code with PKCE; the server holds the client secret).
   - The returned account must be the same person as the Auth0 session: the Microsoft UPN or mail must equal the session email or one of that person's roster aliases. Anything else is refused and nothing is stored.
   - Disconnect deletes the stored token at once and links to My Apps, where the person can remove consent.
2. **Token store and service (P2-2).**
   - Migration 0128 `codex_m365_connections`:
     - `owner_email` primary key, always from the session;
     - `tenant_id` and `ms_user_id` (the Entra object id);
     - `refresh_token_enc` (AES-256-GCM: ciphertext, IV and tag), `key_version`, `scopes`;
     - `created_at`, `updated_at`, `last_used_at`.
   - RLS on with no policies, no AVA grant, marker `0128_codex_m365`.
   - `getGraphAccessToken(request, scopes)` reads the session itself. There is no email argument, so no caller can ask for someone else's token, and a test pins the signature.
   - Access tokens are cached in memory per instance for their lifetime, minus 60 seconds. They are never written to the database or logs.
   - The token response body is never logged. Errors log only the Graph error code.
   - Every Graph call goes through the existing `graphTransport.ts`, so tests never call Microsoft.
3. **Mail links and capture (P2-3).**
   - "Link an email" searches the person's own mailbox (`/me/messages?$search=`, subject, from and date only).
   - It stores `m365_mail` with the immutable message id (`Prefer: IdType="ImmutableId"`) and `owner_email`.
   - "New task from email" prefills the title from the subject and links the message.
   - The preview (subject, from, date, a link that opens it in Outlook on the web) shows only to the owner. Everyone else sees "Email (private to <name>)".
4. **Files (P2-4).**
   - Client SharePoint files: the person pastes a sharing link or a file URL. The server resolves it app-only through the existing AssembledView app's `Sites.Selected` (`/shares/{encoded}/driveItem`), and only for client sites already granted.
   - It stores `m365_file` with the drive and item id. Anyone who can see the task sees the file name and an Open link, because the site is shared.
   - Personal OneDrive files resolve with the owner's delegated `Files.Read`, and the preview is owner-only.
5. **Teams messages (P2-5).**
   - The person pastes a Teams message link ("Copy link").
   - Codex stores `m365_message` with the link's team, channel and message ids. It shows "Teams message", with Open in Teams, to everyone who can see the task.
   - It does not read the message text, so no Teams read scope is needed in phase 2. A Teams message action (a bot) that sends the text to Codex is a phase 5 option.
6. **Switch `codex_m365`** (requires `codex_v2` and `codex_links`, marker `0128_codex_m365`). Off: no Connect button, the M365 routes are 404, and the parser keeps refusing `m365_*`.

Routes, all with codexFlagGuard, then `codex_m365`, then `requireCodexInternalAccess`, then hiddenTaskGuard where there is a task id:

- `GET /api/codex/m365/connect`: starts sign-in, with signed state and PKCE in an httpOnly cookie.
- `GET /api/codex/m365/callback`
- `GET /api/codex/m365/status`: connected, account and scopes. Never the token.
- `POST /api/codex/m365/disconnect`
- `GET /api/codex/m365/mail?q=`
- `POST /api/codex/m365/files/resolve`
- The links POST gains the three `m365_*` kinds, with the owner taken from the session.

## Least-privilege scope plan

| Scope | Type | Asked when | Why | Not asked |
|---|---|---|---|---|
| `openid`, `profile`, `offline_access`, `User.Read` | Delegated | Connect | Who the person is (to match the session), and a refresh token | |
| `Mail.ReadBasic` | Delegated | First "Link an email" | Search their own mailbox and show subject, from and date. No body or attachments. | `Mail.Read` (body), unless Luke wants body previews (decision 2) |
| `Files.Read` | Delegated | First personal OneDrive link | Their own files only | `Files.Read.All` and `Sites.Read.All` (every site and file the person can open) |
| `Sites.Selected` (existing) | Application, AssembledView app | Already granted | Client SharePoint files, only on granted `cli-*` sites | Any delegated site scope |
| Teams | none | | Phase 2 stores the link only | `ChannelMessage.Read.All` (admin consent, every channel the person is in) and `Chat.Read`. Neither is needed until a Teams message action is built. |

- Incremental consent: each feature asks for its own scope the first time it is used. The connection row records what was granted.
- Admin consent for these delegated scopes is recommended, so staff are not blocked by the tenant's user consent setting. Each scope still only reaches the signed-in person's own data.

## Options considered

- **Delegated, per person (chosen).** Each person reaches only their own mail and files. Revocable per person, and it matches "Email (private to <name>)".
- **App-only Mail.Read with Exchange RBAC.** Rejected. One app would read many mailboxes, and keeping RBAC scoping per staff member up to date is manual and easy to get wrong.
- **Reuse the AssembledView app for delegated sign-in.** Rejected. It holds AVA's app-only `Sites.Selected`. Keeping delegated user scopes on a separate app keeps each app's blast radius small, as was done with C-116.
- **Outlook add-in or Teams app first.** Deferred to phase 5. Both need a separate manifest, review and hosting, and the token service built here is their base.
- **Graph change notifications (webhooks) for mail.** Not needed. Links resolve on demand.

## Constraints honoured

- No client-visible surface. No AVA grant on the token table. AVA gets mail and files only through the token service, in a later AVA-thread pack.
- Tenant: every route does its own staff gate. Previews of mail and chats are owner-only, decided on the server, never by hiding in the UI.
- Codex lint boundary: the new store `lib/codex/m365Repo.ts` and `lib/m365/delegatedToken.ts` sit in the Codex zone and the m365 module.
- Machine-to-machine and keys: a new `SigningPurpose` `m365-token` derives the encryption key with HKDF-SHA256 from `APP_SIGNING_SECRET`, with info `assembledview/m365-token/v<key_version>`. No new key env var. The Entra client secret is a real secret and goes in env.
- Migrations are authored only; Luke applies 0128 with the guarded run file.
- No Macro code, text or schema.

## Effort and risk

- **Effort:** about 3 weeks, 8 to 10 commits. Token service and connect, then mail, then files, then the Teams link.
- **Risk:** medium.
  - Stored refresh tokens are the main asset. Mitigations: encryption at rest, no logging, session-only access, delete on disconnect, and the account must match the session.
  - Refresh tokens can't be revoked one at a time through Graph. `revokeSignInSessions` signs the person out everywhere, which is too broad. Disconnect therefore deletes the token, and points the person to My Apps to remove consent.

## Luke's admin run list (only after approval)

Entra portal (entra.microsoft.com), signed in as a Global or Application Administrator:

1. App registrations, New registration.
   - Name `AssembledView Codex M365`. Single tenant (this organisation only).
   - Redirect URI, platform Web: `https://<your production host>/api/codex/m365/callback`. Use the host you log in on, for example `https://assembledview.com.au`; the repo doesn't record whether it is the apex or a subdomain.
2. Authentication.
   - Add a second Web redirect URI: `http://localhost:3000/api/codex/m365/callback`.
   - Leave implicit grant off.
3. Certificates & secrets, New client secret, 12 months. Copy the value straight away (it shows once). A certificate is the production aim, as for the AssembledView app.
4. API permissions, Microsoft Graph, Delegated: `openid`, `profile`, `offline_access`, `User.Read`, `Mail.ReadBasic`, `Files.Read`. Then press Grant admin consent for the organisation.
5. From the app's Overview page, copy the Application (client) ID. The Directory (tenant) ID is the same as `M365_TENANT_ID`.
6. Vercel env vars. Run each command on its own in PowerShell from `C:\Projects\avmediaplan`, and paste the value when asked:
   - `vercel env add CODEX_M365_CLIENT_ID production`
   - `vercel env add CODEX_M365_CLIENT_ID preview`
   - `vercel env add CODEX_M365_CLIENT_SECRET production`
   - `vercel env add CODEX_M365_CLIENT_SECRET preview`
   - For localhost, add both to `.env.local`.
7. When the build is handed over:
   - Apply `sql/supabase/<date>_0128_codex_m365_SUPABASE.sql`, as with 0127.
   - Turn on `codex_m365` on the Admin Features page, after `codex_links`.
   - Connect your own account first.

Nothing changes on the AssembledView or partner-ingest apps.

## Decisions for Luke

1. Approve phase 2 as scoped above. Recommended: yes.
2. Mail preview depth. Recommended: `Mail.ReadBasic` (subject, from and date; no body). The alternative, `Mail.Read`, gives a body snippet but reads full message bodies.
3. Key rotation. Recommended: the encryption key derives from `APP_SIGNING_SECRET` with a version label. Rotating that secret, or bumping the version, asks everyone to reconnect once; there is no re-encryption job. The alternative is a separate key env var with a previous-key slot for silent rotation.
4. Teams in phase 2. Recommended: link only (no Teams read scope). The alternative is a Teams message action (Azure Bot registration) that sends message text, which belongs in phase 5.

## Confidence

80%. It would rise with:

- the production host for the redirect URI;
- the tenant's user consent setting (whether staff can consent to `Mail.ReadBasic` themselves, or admin consent is required);
- whether Auth0 login already goes through Entra. If it does, the account match is simpler, but a separate consent is still needed for Graph scopes.
