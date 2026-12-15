-- 0168: client set-up and onboarding (CC1). Paste the whole file into the Supabase SQL editor and press Run.
-- Safe to run before the code is live, and safe to run twice (it checks its marker first).
-- Creates three tables (RLS on), seeds the two onboarding checklists, records the marker. Touches no existing table.
-- The last statement returns one grid of checks: every row should say true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0168_client_onboarding') THEN
    RAISE NOTICE '0168 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.client_setups') IS NOT NULL
     OR to_regclass('public.client_onboarding_template_items') IS NOT NULL
     OR to_regclass('public.client_onboarding_items') IS NOT NULL THEN
    RAISE EXCEPTION '0168 tables already exist without the 0168 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.client_setups (
    client_id      bigint PRIMARY KEY REFERENCES public.clients (id),
    status         text NOT NULL DEFAULT 'setting_up',
    template       text NOT NULL DEFAULT 'full',
    start_date     date NOT NULL,
    lead_email     text,
    opportunity_id bigint,
    started_by     text NOT NULL,
    started_at     timestamptz NOT NULL DEFAULT now(),
    closed_by      text,
    closed_at      timestamptz,
    updated_by     text,
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_setups_status_check CHECK (status IN ('setting_up', 'active', 'archived')),
    CONSTRAINT client_setups_template_check CHECK (template IN ('full', 'light'))
  );
  CREATE INDEX client_setups_status_idx ON public.client_setups (status);
  ALTER TABLE public.client_setups ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_setups IS
    'One row per client being onboarded (Q570). setting_up until onboarding closes (active) or is archived. Never deleted. Staff only.';

  CREATE TABLE public.client_onboarding_template_items (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    template    text NOT NULL,
    item_key    text NOT NULL,
    phase       smallint NOT NULL,
    label       text NOT NULL,
    owner_role  text NOT NULL,
    how         text NOT NULL,
    due_day     integer NOT NULL,
    required    text NOT NULL,
    auto_rule   text,
    sort        integer NOT NULL,
    active      boolean NOT NULL DEFAULT true,
    updated_by  text NOT NULL DEFAULT 'seed@0168',
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_onboarding_template_items_uq UNIQUE (template, item_key),
    CONSTRAINT client_onboarding_template_items_template_check CHECK (template IN ('full', 'light')),
    CONSTRAINT client_onboarding_template_items_phase_check CHECK (phase BETWEEN 1 AND 5),
    CONSTRAINT client_onboarding_template_items_due_check CHECK (due_day BETWEEN 0 AND 365),
    CONSTRAINT client_onboarding_template_items_required_check CHECK (required IN ('R', 'D30'))
  );
  ALTER TABLE public.client_onboarding_template_items ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_onboarding_template_items IS
    'The onboarding checklist templates (full 30 days, light 14 days), edited on Admin > Onboarding checklist (Q570, Q571). Rows are turned off, never deleted.';

  INSERT INTO public.client_onboarding_template_items
    (template, item_key, phase, label, owner_role, how, due_day, required, auto_rule, sort)
  VALUES
    ('full', '1.1', 1, 'Appointment confirmed in writing, start date agreed. Email saved to 07. Admin', 'Account lead', 'Upload or tick', 5, 'R', NULL, 10),
    ('full', '1.2', 1, 'Conflict check done against existing clients', 'Managing director', 'Tick with note', 5, 'R', NULL, 20),
    ('full', '1.3', 1, 'Client code, display name, legal name, slug fixed (3 to 8 lower case letters; AV checks the code, site and Team are free)', 'Account lead', 'Auto at Start', 5, 'R', 'start', 30),
    ('full', '1.4', 1, 'Details: legal name, ABN (checked on the ABN register), address, key contact and backup', 'Account lead (AVA helps)', 'Auto when saved', 5, 'R', 'details', 40),
    ('full', '1.5', 1, 'Billing entities: one per legal entity or business unit that needs its own invoices', 'Account lead, finance', 'Tick', 5, 'R', NULL, 50),
    ('full', '1.6', 1, 'Fees and commission retained, by channel, free entry', 'Account lead', 'Auto when saved', 5, 'R', 'fees', 60),
    ('full', '1.7', 1, 'Retainer: yes or no; if yes, amount, first month, billing frequency, performance payment tick', 'Account lead', 'Auto when saved', 5, 'R', 'retainer', 70),
    ('full', '1.8', 1, 'Payment terms, PO rules, invoice split rules, who pays each platform (client card, our invoice, our credit line)', 'Finance, account lead', 'Tick, notes kept', 5, 'R', NULL, 80),
    ('full', '1.9', 1, 'Credit check passed, or prepayment agreed (FIN-02); credit insurance cover noted', 'Finance', 'Tick with result', 5, 'R', NULL, 90),
    ('full', '1.10', 1, 'Services Agreement and Terms and Conditions filled by AVA, downloaded, sent by a person', 'Account lead', 'Auto when made', 5, 'R', NULL, 100),
    ('full', '1.11', 1, 'Signed agreement uploaded to 03. Contracts (or an admin''s start-without with reason)', 'Account lead', 'Auto on upload', 5, 'R', NULL, 110),
    ('full', '1.12', 1, 'Letter of Appointment signed and sent to media owners (only if needed)', 'Account lead', 'Upload, or not needed', 5, 'D30', NULL, 120),
    ('full', '1.13', 1, 'Xero contact made for each billing entity; payment terms match the signed agreement, never the Xero default', 'Finance', 'Auto when AV matches it, finance confirms terms', 5, 'R', NULL, 130),
    ('full', '1.14', 1, 'Our supplier details sent to the client''s accounts payable (if they need a supplier form)', 'Finance', 'Tick', 5, 'D30', NULL, 140),
    ('full', '1.15', 1, 'Client Team "Name-code", 8 General folders, owners and members, no client users on the internal site', 'AV, one grant line by an admin', 'Auto', 5, 'R', 'team', 150),
    ('full', '1.16', 1, 'Pitch files copied to 02. Pitch (from a won opportunity)', 'AV', 'Auto', 5, 'D30', NULL, 160),
    ('full', '1.17', 1, 'MyHours client and projects with budget hours', 'Finance', 'Tick', 5, 'D30', NULL, 170),
    ('full', '1.18', 1, 'Onboarding tasks made with owners and dates', 'AV', 'Auto at Start', 5, 'R', 'start', 180),
    ('full', '1.19', 1, 'Welcome email and information request sent, each request with a needed-by date', 'Account lead', 'Tick', 5, 'D30', NULL, 190),
    ('full', '1.20', 1, 'AI statement (AI-06) sent; client''s answer on AI-made creative recorded', 'Account lead', 'Tick with answer', 5, 'D30', NULL, 200),
    ('full', '2.1', 2, 'Kick-off booked; client decision-makers, other agencies (creative, PR, web) and our team invited', 'Account lead', 'Tick', 10, 'D30', NULL, 210),
    ('full', '2.2', 2, 'Asked whether the meeting can be recorded (Fireflies); answer noted', 'Account lead', 'Tick with answer', 10, 'D30', NULL, 220),
    ('full', '2.3', 2, 'Kick-off held (CS-02''s 10-item agenda)', 'Client director', 'Auto when a Fireflies meeting is linked, or tick', 10, 'D30', 'meeting', 230),
    ('full', '2.4', 2, 'Contact report and actions sent within 1 business day (AVA drafts it from the Fireflies notes)', 'Account lead', 'Upload or tick', 11, 'D30', NULL, 240),
    ('full', '2.5', 2, 'Approvers named by type: plans and budgets, creative, legal, finance', 'Account lead', 'Saved on the client', 10, 'D30', NULL, 250),
    ('full', '3.1', 3, 'Access request sent by day 5: one line per platform with our manager account IDs and two named invitees (AVA writes it from the register)', 'Account lead', 'Tick', 5, 'D30', NULL, 260),
    ('full', '3.2', 3, 'Each platform in scope granted at the right level, with two of our people holding it', 'Executive', 'Register row Granted', 14, 'D30', NULL, 270),
    ('full', '3.3', 3, 'Third parties (web host, developer, old agency) introduced for anything they control, such as Search Console and tags', 'Account lead', 'Tick', 14, 'D30', NULL, 280),
    ('full', '3.4', 3, 'Each reporting platform added to the data feed', 'Head of digital and innovation', 'Tick per platform', 14, 'D30', NULL, 290),
    ('full', '3.5', 3, 'Data arriving in AV for each reporting platform', 'AV', 'Auto per platform', 14, 'D30', NULL, 300),
    ('full', '3.6', 3, 'Access confirmed back to the client in writing', 'Account lead', 'Tick', 14, 'D30', NULL, 310),
    ('full', '3.7', 3, 'Client Playbook written and approved by the client by day 14 (AVA drafts it on the brand template)', 'Account lead, client director reviews', 'Upload approved copy', 14, 'D30', NULL, 320),
    ('full', '3.8', 3, 'Client dashboard users made, and a test login sees only this client', 'Head of digital and innovation', 'Auto when a user exists, test ticked by a person', 14, 'D30', NULL, 330),
    ('full', '3.9', 3, 'Recurring WIP, monthly review and first QBR booked', 'Account lead', 'Tick', 14, 'D30', NULL, 340),
    ('full', '3.10', 3, 'Transitions only: read-only access to the old agency''s accounts at least 3 weeks before handover; handover date, billing switch date, and who removes the old agency''s users agreed in writing', 'Head of digital and innovation', 'Tick each', 14, 'D30', NULL, 350),
    ('full', '3.11', 3, 'Transitions only: live bookings taken over with no gap; existing plans loaded into AV with MBA numbers', 'Executive', 'Auto when campaigns exist', 14, 'D30', NULL, 360),
    ('full', '4.1', 4, 'Onboarding questionnaire (search, social, tracking, ways of working) gone through with the client', 'Account lead, channel leads', 'Upload', 30, 'D30', NULL, 370),
    ('full', '4.2', 4, 'Accounts and tracking audited; conversion events and tags written down (Digital Decode where in scope)', 'Head of digital and innovation', 'Upload', 30, 'D30', NULL, 380),
    ('full', '4.3', 4, 'KPIs and targets agreed and entered in AV', 'Head of digital and innovation, account lead', 'Auto when KPIs are saved for the client', 30, 'D30', NULL, 390),
    ('full', '4.4', 4, 'Conversion events picked in AV for the client''s dashboards', 'Head of digital and innovation', 'Auto when saved', 30, 'D30', NULL, 400),
    ('full', '4.5', 4, 'Data sharing and audience rules agreed (first-party data, consent)', 'Head of digital and innovation', 'Tick with note', 30, 'D30', NULL, 410),
    ('full', '4.6', 4, 'Client profile and client brain written (AVA drafts from website, pitch files, kick-off)', 'Account lead', 'Auto when saved', 30, 'D30', 'brain', 420),
    ('full', '4.7', 4, 'First brief received, or 90-day plan agreed; first campaign made in AV', 'Planning director', 'Auto when the first campaign exists', 30, 'D30', 'campaign', 430),
    ('full', '4.8', 4, 'Website added to Roz', 'AV', 'Auto', 30, 'D30', 'roz', 440),
    ('full', '5.1', 5, 'Internal check: every open item has an owner and a date', 'Account lead', 'Auto when nothing is open without one', 30, 'D30', 'owners', 450),
    ('full', '5.2', 5, 'Day 30 review held with the client; 30, 60, 90 day plan confirmed', 'Client director', 'Tick', 30, 'D30', NULL, 460),
    ('full', '5.3', 5, 'Onboarding closed; checklist saved as a PDF to 07. Admin', 'Client director', 'Press Close', 30, 'D30', NULL, 470),
    ('light', '1.3', 1, 'Client code, display name, legal name, slug fixed (3 to 8 lower case letters; AV checks the code, site and Team are free)', 'Account lead', 'Auto at Start', 3, 'R', 'start', 10),
    ('light', '1.4', 1, 'Details: legal name, ABN (checked on the ABN register), address, key contact and backup', 'Account lead (AVA helps)', 'Auto when saved', 3, 'R', 'details', 20),
    ('light', '1.6', 1, 'Fees and commission retained, by channel, free entry', 'Account lead', 'Auto when saved', 3, 'R', 'fees', 30),
    ('light', '1.7', 1, 'Retainer: yes or no; if yes, amount, first month, billing frequency, performance payment tick', 'Account lead', 'Auto when saved', 3, 'R', 'retainer', 40),
    ('light', '1.8', 1, 'Payment terms, PO rules, invoice split rules, who pays each platform (client card, our invoice, our credit line)', 'Finance, account lead', 'Tick, notes kept', 3, 'R', NULL, 50),
    ('light', '1.10', 1, 'Services Agreement and Terms and Conditions filled by AVA, downloaded, sent by a person', 'Account lead', 'Auto when made', 3, 'R', NULL, 60),
    ('light', '1.11', 1, 'Signed agreement uploaded to 03. Contracts (or an admin''s start-without with reason)', 'Account lead', 'Auto on upload', 3, 'R', NULL, 70),
    ('light', '1.15', 1, 'Client Team "Name-code", 8 General folders, owners and members, no client users on the internal site', 'AV, one grant line by an admin', 'Auto', 3, 'R', 'team', 80),
    ('light', '1.18', 1, 'Onboarding tasks made with owners and dates', 'AV', 'Auto at Start', 3, 'R', 'start', 90),
    ('light', '1.19', 1, 'Welcome email and information request sent, each request with a needed-by date', 'Account lead', 'Tick', 3, 'D30', NULL, 100),
    ('light', '2.1', 2, 'Kick-off booked; client decision-makers, other agencies (creative, PR, web) and our team invited', 'Account lead', 'Tick', 5, 'D30', NULL, 110),
    ('light', '2.3', 2, 'Kick-off held (CS-02''s 10-item agenda)', 'Client director', 'Auto when a Fireflies meeting is linked, or tick', 5, 'D30', 'meeting', 120),
    ('light', '2.4', 2, 'Contact report and actions sent within 1 business day (AVA drafts it from the Fireflies notes)', 'Account lead', 'Upload or tick', 5, 'D30', NULL, 130),
    ('light', '3.1', 3, 'Access request sent by day 5: one line per platform with our manager account IDs and two named invitees (AVA writes it from the register)', 'Account lead', 'Tick', 5, 'D30', NULL, 140),
    ('light', '3.2', 3, 'Each platform in scope granted at the right level, with two of our people holding it', 'Executive', 'Register row Granted', 10, 'D30', NULL, 150),
    ('light', '3.4', 3, 'Each reporting platform added to the data feed', 'Head of digital and innovation', 'Tick per platform', 10, 'D30', NULL, 160),
    ('light', '3.5', 3, 'Data arriving in AV for each reporting platform', 'AV', 'Auto per platform', 10, 'D30', NULL, 170),
    ('light', '3.6', 3, 'Access confirmed back to the client in writing', 'Account lead', 'Tick', 10, 'D30', NULL, 180),
    ('light', '4.3', 4, 'KPIs and targets agreed and entered in AV', 'Head of digital and innovation, account lead', 'Auto when KPIs are saved for the client', 14, 'D30', NULL, 190),
    ('light', '4.6', 4, 'Client profile and client brain written (AVA drafts from website, pitch files, kick-off)', 'Account lead', 'Auto when saved', 14, 'D30', 'brain', 200),
    ('light', '4.7', 4, 'First brief received, or 90-day plan agreed; first campaign made in AV', 'Planning director', 'Auto when the first campaign exists', 14, 'D30', 'campaign', 210),
    ('light', '5.1', 5, 'Internal check: every open item has an owner and a date', 'Account lead', 'Auto when nothing is open without one', 14, 'D30', 'owners', 220),
    ('light', '5.2', 5, 'Day 30 review held with the client; 30, 60, 90 day plan confirmed', 'Client director', 'Tick', 14, 'D30', NULL, 230),
    ('light', '5.3', 5, 'Onboarding closed; checklist saved as a PDF to 07. Admin', 'Client director', 'Press Close', 14, 'D30', NULL, 240);

  CREATE TABLE public.client_onboarding_items (
    client_id     bigint NOT NULL REFERENCES public.clients (id),
    item_key      text NOT NULL,
    state         text NOT NULL,
    note          text,
    owner_email   text,
    waiting_since date,
    done_by       text,
    done_at       timestamptz,
    updated_by    text NOT NULL,
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_onboarding_items_pkey PRIMARY KEY (client_id, item_key),
    CONSTRAINT client_onboarding_items_state_check CHECK (state IN ('todo', 'waiting', 'done', 'not_needed'))
  );
  ALTER TABLE public.client_onboarding_items ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_onboarding_items IS
    'Onboarding items a person changed, per client. Items AV ticks itself are worked out at read time and not stored. Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0168_client_onboarding', 'client_setups, client_onboarding_template_items (seeded), client_onboarding_items. RLS on, no ava grant.');
END
$$;

SELECT 'marker 0168 recorded' AS check_name,
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0168_client_onboarding') AS ok
UNION ALL
SELECT 'client_setups has RLS on',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.client_setups')), false)
UNION ALL
SELECT 'client_onboarding_items has RLS on',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.client_onboarding_items')), false)
UNION ALL
SELECT 'template items has RLS on',
       coalesce((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.client_onboarding_template_items')), false)
UNION ALL
SELECT 'full checklist has 47 items',
       (SELECT count(*) FROM public.client_onboarding_template_items WHERE template = 'full') = 47
UNION ALL
SELECT 'light checklist has 24 items',
       (SELECT count(*) FROM public.client_onboarding_template_items WHERE template = 'light') = 24;

-- UNDO (only before anyone starts a set-up; the two client tables start empty):
-- DROP TABLE public.client_onboarding_items; DROP TABLE public.client_onboarding_template_items; DROP TABLE public.client_setups;
-- DELETE FROM public.migration_markers WHERE key = '0168_client_onboarding';
