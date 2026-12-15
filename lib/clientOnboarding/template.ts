/**
 * The client onboarding checklist (Luke Q570 to Q579, 15 Dec 2026), from the
 * CS-02, CS-03 and CS-04 drafts. This list seeds SQL 0168; after that the
 * Admin > Onboarding checklist page edits the rows in
 * client_onboarding_template_items, which the app reads. Pure.
 */

export const ONBOARDING_TEMPLATES = ["full", "light"] as const
export type OnboardingTemplate = (typeof ONBOARDING_TEMPLATES)[number]
export const TEMPLATE_LABEL: Record<OnboardingTemplate, string> = {
  full: "Full (new client, 30 days)",
  light: "Light (new brand or single service, 14 days)",
}
export const TEMPLATE_DAYS: Record<OnboardingTemplate, number> = { full: 30, light: 14 }

export const PHASES = [
  { phase: 1, label: "Contract and set-up" },
  { phase: 2, label: "Kick-off" },
  { phase: 3, label: "Secure and stabilise" },
  { phase: 4, label: "Decode" },
  { phase: 5, label: "Day 30 review" },
] as const

/** R = needed before the client is Ready. D30 = needed before the Day 30 close. */
export type Required = "R" | "D30"

/**
 * Evidence AV can see for itself. Each item with one ticks itself when the
 * evidence is there (lib/clientOnboarding/evidence.server.ts).
 */
// contract_made and contract_signed were added by 0169 (CC4), which sets them on items 1.10 and 1.11.
const AUTO_RULES = ["start", "details", "fees", "retainer", "team", "meeting", "brain", "campaign", "roz", "owners", "contract_made", "contract_signed", "pitch"] as const
export type AutoRule = (typeof AUTO_RULES)[number]

export type TemplateItem = {
  template: OnboardingTemplate
  key: string
  phase: number
  label: string
  ownerRole: string
  how: string
  dueDay: number
  required: Required
  auto: AutoRule | null
  sort: number
}

// key, phase, label, owner role, how it is ticked, full due day, R or D30, auto rule, light due day (null = not in light)
type Row = [string, number, string, string, string, number, Required, AutoRule | null, number | null]
const ROWS: Row[] = [
  ["1.1", 1, "Appointment confirmed in writing, start date agreed. Email saved to 07. Admin", "Account lead", "Upload or tick", 5, "R", null, null],
  ["1.2", 1, "Conflict check done against existing clients", "Managing director", "Tick with note", 5, "R", null, null],
  ["1.3", 1, "Client code, display name, legal name, slug fixed (3 to 8 lower case letters; AV checks the code, site and Team are free)", "Account lead", "Auto at Start", 5, "R", "start", 3],
  ["1.4", 1, "Details: legal name, ABN (checked on the ABN register), address, key contact and backup", "Account lead (AVA helps)", "Auto when saved", 5, "R", "details", 3],
  ["1.5", 1, "Billing entities: one per legal entity or business unit that needs its own invoices", "Account lead, finance", "Tick", 5, "R", null, null],
  ["1.6", 1, "Fees and commission retained, by channel, free entry", "Account lead", "Auto when saved", 5, "R", "fees", 3],
  ["1.7", 1, "Retainer: yes or no; if yes, amount, first month, billing frequency, performance payment tick", "Account lead", "Auto when saved", 5, "R", "retainer", 3],
  ["1.8", 1, "Payment terms, PO rules, invoice split rules, who pays each platform (client card, our invoice, our credit line)", "Finance, account lead", "Tick, notes kept", 5, "R", null, 3],
  ["1.9", 1, "Credit check passed, or prepayment agreed (FIN-02); credit insurance cover noted", "Finance", "Tick with result", 5, "R", null, null],
  ["1.10", 1, "Services Agreement and Terms and Conditions filled by AVA, downloaded, sent by a person", "Account lead", "Auto when made", 5, "R", "contract_made", 3],
  ["1.11", 1, "Signed agreement uploaded to 03. Contracts (or an admin's start-without with reason)", "Account lead", "Auto on upload", 5, "R", "contract_signed", 3],
  ["1.12", 1, "Letter of Appointment signed and sent to media owners (only if needed)", "Account lead", "Upload, or not needed", 5, "D30", null, null],
  ["1.13", 1, "Xero contact made for each billing entity; payment terms match the signed agreement, never the Xero default", "Finance", "Auto when AV matches it, finance confirms terms", 5, "R", null, null],
  ["1.14", 1, "Our supplier details sent to the client's accounts payable (if they need a supplier form)", "Finance", "Tick", 5, "D30", null, null],
  ["1.15", 1, "Client Team \"Name-code\", 8 General folders, owners and members, no client users on the internal site", "AV, one grant line by an admin", "Auto", 5, "R", "team", 3],
  ["1.16", 1, "Pitch files copied to 02. Pitch (from a won opportunity)", "AV", "Auto", 5, "D30", "pitch", null],
  ["1.17", 1, "MyHours client and projects with budget hours", "Finance", "Tick", 5, "D30", null, null],
  ["1.18", 1, "Onboarding tasks made with owners and dates", "AV", "Auto at Start", 5, "R", "start", 3],
  ["1.19", 1, "Welcome email and information request sent, each request with a needed-by date", "Account lead", "Tick", 5, "D30", null, 3],
  ["1.20", 1, "AI statement (AI-06) sent; client's answer on AI-made creative recorded", "Account lead", "Tick with answer", 5, "D30", null, null],
  ["2.1", 2, "Kick-off booked; client decision-makers, other agencies (creative, PR, web) and our team invited", "Account lead", "Tick", 10, "D30", null, 5],
  ["2.2", 2, "Asked whether the meeting can be recorded (Fireflies); answer noted", "Account lead", "Tick with answer", 10, "D30", null, null],
  ["2.3", 2, "Kick-off held (CS-02's 10-item agenda)", "Client director", "Auto when a Fireflies meeting is linked, or tick", 10, "D30", "meeting", 5],
  ["2.4", 2, "Contact report and actions sent within 1 business day (AVA drafts it from the Fireflies notes)", "Account lead", "Upload or tick", 11, "D30", null, 5],
  ["2.5", 2, "Approvers named by type: plans and budgets, creative, legal, finance", "Account lead", "Saved on the client", 10, "D30", null, null],
  ["3.1", 3, "Access request sent by day 5: one line per platform with our manager account IDs and two named invitees (AVA writes it from the register)", "Account lead", "Tick", 5, "D30", null, 5],
  ["3.2", 3, "Each platform in scope granted at the right level, with two of our people holding it", "Executive", "Register row Granted", 14, "D30", null, 10],
  ["3.3", 3, "Third parties (web host, developer, old agency) introduced for anything they control, such as Search Console and tags", "Account lead", "Tick", 14, "D30", null, null],
  ["3.4", 3, "Each reporting platform added to the data feed", "Head of digital and innovation", "Tick per platform", 14, "D30", null, 10],
  ["3.5", 3, "Data arriving in AV for each reporting platform", "AV", "Auto per platform", 14, "D30", null, 10],
  ["3.6", 3, "Access confirmed back to the client in writing", "Account lead", "Tick", 14, "D30", null, 10],
  ["3.7", 3, "Client Playbook written and approved by the client by day 14 (AVA drafts it on the brand template)", "Account lead, client director reviews", "Upload approved copy", 14, "D30", null, null],
  ["3.8", 3, "Client dashboard users made, and a test login sees only this client", "Head of digital and innovation", "Auto when a user exists, test ticked by a person", 14, "D30", null, null],
  ["3.9", 3, "Recurring WIP, monthly review and first QBR booked", "Account lead", "Tick", 14, "D30", null, null],
  ["3.10", 3, "Transitions only: read-only access to the old agency's accounts at least 3 weeks before handover; handover date, billing switch date, and who removes the old agency's users agreed in writing", "Head of digital and innovation", "Tick each", 14, "D30", null, null],
  ["3.11", 3, "Transitions only: live bookings taken over with no gap; existing plans loaded into AV with MBA numbers", "Executive", "Auto when campaigns exist", 14, "D30", null, null],
  ["4.1", 4, "Onboarding questionnaire (search, social, tracking, ways of working) gone through with the client", "Account lead, channel leads", "Upload", 30, "D30", null, null],
  ["4.2", 4, "Accounts and tracking audited; conversion events and tags written down (Digital Decode where in scope)", "Head of digital and innovation", "Upload", 30, "D30", null, null],
  ["4.3", 4, "KPIs and targets agreed and entered in AV", "Head of digital and innovation, account lead", "Auto when KPIs are saved for the client", 30, "D30", null, 14],
  ["4.4", 4, "Conversion events picked in AV for the client's dashboards", "Head of digital and innovation", "Auto when saved", 30, "D30", null, null],
  ["4.5", 4, "Data sharing and audience rules agreed (first-party data, consent)", "Head of digital and innovation", "Tick with note", 30, "D30", null, null],
  ["4.6", 4, "Client profile and client brain written (AVA drafts from website, pitch files, kick-off)", "Account lead", "Auto when saved", 30, "D30", "brain", 14],
  ["4.7", 4, "First brief received, or 90-day plan agreed; first campaign made in AV", "Planning director", "Auto when the first campaign exists", 30, "D30", "campaign", 14],
  ["4.8", 4, "Website added to Roz", "AV", "Auto", 30, "D30", "roz", null],
  ["5.1", 5, "Internal check: every open item has an owner and a date", "Account lead", "Auto when nothing is open without one", 30, "D30", "owners", 14],
  ["5.2", 5, "Day 30 review held with the client; 30, 60, 90 day plan confirmed", "Client director", "Tick", 30, "D30", null, 14],
  ["5.3", 5, "Onboarding closed; checklist saved as a PDF to 07. Admin", "Client director", "Press Close", 30, "D30", null, 14],
]

/** The seed rows for both templates, in order. */
export const DEFAULT_TEMPLATE_ITEMS: TemplateItem[] = ONBOARDING_TEMPLATES.flatMap((template) =>
  ROWS.filter((r) => template === "full" || r[8] !== null).map(([key, phase, label, ownerRole, how, fullDue, required, auto, lightDue], i) => ({
    template,
    key,
    phase,
    label,
    ownerRole,
    how,
    dueDay: template === "full" ? fullDue : (lightDue as number),
    required,
    auto,
    sort: (i + 1) * 10,
  })),
)

export function isTemplate(v: unknown): v is OnboardingTemplate {
  return typeof v === "string" && (ONBOARDING_TEMPLATES as readonly string[]).includes(v)
}
export function isAutoRule(v: unknown): v is AutoRule {
  return typeof v === "string" && (AUTO_RULES as readonly string[]).includes(v)
}
