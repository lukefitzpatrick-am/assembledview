"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status-pill";
import { OnboardingDetailsCard } from "@/components/client-hub/OnboardingDetailsCard";
import type { FormAnswers } from "@/lib/clientOnboarding/formFields";
import { OnboardingContractCard } from "@/components/client-hub/OnboardingContractCard";
import { OnboardingTeamsCard } from "@/components/client-hub/OnboardingTeamsCard";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/use-toast";
import {
  ITEM_STATES,
  STATE_LABEL,
  type ItemState,
  type ItemView,
  type Lateness,
  type OnboardingView,
  type SetupStatus,
} from "@/lib/clientOnboarding/rules";
import {
  ONBOARDING_TEMPLATES,
  TEMPLATE_LABEL,
  type OnboardingTemplate,
} from "@/lib/clientOnboarding/template";
import type { Tone } from "@/lib/design/status";
import { formatDateShort } from "@/lib/format/date";

type Staff = { email: string; name: string };
type Setup = {
  status: SetupStatus;
  template: OnboardingTemplate;
  leadEmail: string | null;
  startDate: string;
  closedBy: string | null;
  closedAt: string | null;
};
type Load =
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ok";
      ready: boolean;
      setup: Setup | null;
      view: OnboardingView | null;
      opportunity: { id: number; name: string } | null;
      staff: Staff[];
      formAnswers?: FormAnswers;
    };

const LATE: Record<
  Lateness,
  { tone: Tone; label: (days: number) => string } | null
> = {
  none: null,
  over: { tone: "neutral", label: (d) => `${d} day${d === 1 ? "" : "s"} over` },
  amber: { tone: "attention", label: (d) => `${d} days over` },
  red: { tone: "critical", label: (d) => `${d} days over` },
};
const STATUS_PILL: Record<SetupStatus, { tone: Tone; label: string }> = {
  setting_up: { tone: "attention", label: "Onboarding" },
  active: { tone: "outcome", label: "Onboarding closed" },
  archived: { tone: "cancelled", label: "Set-up archived" },
};

/** Q689: a phase with every item done or not needed folds to its title line until opened. */
function PhaseSection({
  phase,
  label,
  done,
  total,
  children,
}: {
  phase: number;
  label: string;
  done: number;
  total: number;
  children: React.ReactNode;
}) {
  const complete = done === total;
  // A phase that reopens (an auto tick undone) shows again: only a complete phase can be folded.
  const [userOpen, setUserOpen] = useState(false);
  const open = !complete || userOpen;
  return (
    <section
      className="rounded-card border border-border bg-card p-4"
      aria-label={`Phase ${phase}`}
    >
      <div
        className={`flex items-center justify-between gap-2 ${open ? "mb-2" : ""}`}
      >
        <h3 className="text-sm font-semibold">
          Phase {phase}. {label}
        </h3>
        <span className="flex items-center gap-3">
          <StatusPill
            tone={complete ? "outcome" : "neutral"}
            dot={false}
            label={`${done} of ${total}`}
          />
          {complete ? (
            <button
              type="button"
              className="text-sm font-medium underline"
              onClick={() => setUserOpen(!userOpen)}
            >
              {open ? "Hide" : "Show"}
            </button>
          ) : null}
        </span>
      </div>
      {open ? <ul className="divide-y divide-border">{children}</ul> : null}
    </section>
  );
}

/**
 * The Onboarding tab on the client hub (CC1, Luke Q570 to Q579). Five phases,
 * an owner, a due date and a state per item. Items AV can see the evidence for
 * tick themselves. Admin only, like the hub.
 */
export function HubOnboardingTab({ clientId }: { clientId: number | null }) {
  const { toast } = useToast();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!clientId) return setLoad({ status: "error" });
    try {
      const res = await fetch(`/api/clients/${clientId}/onboarding`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return setLoad({ status: "error" });
      setLoad({ status: "ok", ...(await res.json()) });
    } catch {
      setLoad({ status: "error" });
    }
  }, [clientId]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/clients/${clientId}/onboarding`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok)
          toast({
            title: "Not saved",
            description: json.error ?? "Try again.",
            variant: "destructive",
          });
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [clientId, refresh, toast],
  );

  if (load.status === "loading") return <LoadingState rows={6} />;
  if (load.status === "error")
    return (
      <ErrorState
        message="Onboarding could not be loaded."
        onRetry={() => void refresh()}
      />
    );
  if (!load.ready) {
    return (
      <p className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">
        Onboarding needs SQL 0168 to be run first.
      </p>
    );
  }
  const staffName = (email: string | null) =>
    email
      ? (load.staff.find((s) => s.email === email)?.name ?? email)
      : "No owner";
  if (!load.setup || !load.view)
    return (
      <StartOnboarding
        staff={load.staff}
        busy={busy}
        onStart={(b) => void post({ action: "start", ...b })}
      />
    );

  const { setup, view } = load;
  const open = setup.status === "setting_up";
  const pill = STATUS_PILL[setup.status];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-card border border-border bg-card p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              tone={pill.tone}
              label={
                open
                  ? `${pill.label}, day ${view.day} of ${view.totalDays}`
                  : pill.label
              }
            />
            <span className="text-sm text-muted-foreground">
              {TEMPLATE_LABEL[setup.template]}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Account lead {staffName(setup.leadEmail)} · started{" "}
            {formatDateShort(setup.startDate)}
            {setup.closedAt
              ? ` · ${setup.status === "active" ? "closed" : "archived"} ${formatDateShort(setup.closedAt)} by ${staffName(setup.closedBy)}`
              : ""}
          </p>
          {load.opportunity ? (
            <p className="text-sm">
              From won opportunity{" "}
              <Link
                className="underline"
                href={`/new-business/opportunities/${load.opportunity.id}`}
              >
                {load.opportunity.name}
              </Link>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {open ? (
            <>
              <Button
                disabled={busy || view.closeLeft.length > 0}
                title={
                  view.closeLeft.length > 0
                    ? `${view.closeLeft.length} items still open`
                    : undefined
                }
                onClick={() => void post({ action: "status", to: "active" })}
              >
                Close onboarding
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void post({ action: "status", to: "archived" })}
              >
                Archive set-up
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void post({ action: "status", to: "setting_up" })}
            >
              Reopen onboarding
            </Button>
          )}
        </div>
      </div>

      {open && clientId ? (
        <OnboardingDetailsCard
          clientId={clientId}
          fromOpportunity={Boolean(load.opportunity)}
          done={view.phases.some((p) => p.items.some((i) => i.auto === "details" && i.state === "done"))}
          formAnswers={load.formAnswers ?? {}}
          onSaved={() => void refresh()}
        />
      ) : null}

      {clientId ? (
        <OnboardingContractCard clientId={clientId} onChanged={() => void refresh()} />
      ) : null}

      {clientId ? (
        <OnboardingTeamsCard clientId={clientId} staff={load.staff} onChanged={() => void refresh()} />
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile
          big={`${view.done} of ${view.total}`}
          small="items done or not needed"
        />
        <Tile
          big={String(view.amber + view.red)}
          small={`over by 3 business days or more${view.red ? ` (${view.red} over 10)` : ""}`}
        />
        <Tile
          big={view.readyLeft.length === 0 ? "Ready" : "Not ready"}
          small={
            view.readyLeft.length === 0
              ? "Every item needed before the first booking is done."
              : `Needed before the first booking: ${view.readyLeft.length} left (${view.readyLeft
                  .slice(0, 3)
                  .map((i) => i.key)
                  .join(", ")}${view.readyLeft.length > 3 ? " and more" : ""})`
          }
        />
      </div>

      {view.phases.map((phase) => (
        <PhaseSection
          key={phase.phase}
          phase={phase.phase}
          label={phase.label}
          done={phase.done}
          total={phase.items.length}
        >
          {phase.items.map((item) => (
            <ItemRow
              key={item.key}
              item={item}
              staff={load.staff}
              disabled={busy || !open}
              onSave={(b) =>
                void post({ action: "item", key: item.key, ...b })
              }
            />
          ))}
        </PhaseSection>
      ))}
      <p className="text-xs text-muted-foreground">
        R items are needed before the client is Ready; the rest before the Day
        30 close. Change the checklist on{" "}
        <Link
          href="/admin/onboarding-checklist"
          className="underline underline-offset-4"
        >
          Admin › Onboarding checklist
        </Link>
        .
      </p>
    </div>
  );
}

function Tile({ big, small }: { big: string; small: string }) {
  return (
    <div className="rounded-card border border-border bg-card p-4">
      <div className="text-xl font-semibold tabular-nums">{big}</div>
      <div className="text-xs text-muted-foreground">{small}</div>
    </div>
  );
}

function ItemRow({
  item,
  staff,
  disabled,
  onSave,
}: {
  item: ItemView;
  staff: Staff[];
  disabled: boolean;
  onSave: (b: {
    state: ItemState;
    note: string | null;
    ownerEmail: string | null;
  }) => void;
}) {
  const [note, setNote] = useState(item.note ?? "");
  useEffect(() => setNote(item.note ?? ""), [item.note]);
  const save = (
    patch: Partial<{
      state: ItemState;
      note: string | null;
      ownerEmail: string | null;
    }>,
  ) =>
    onSave({
      state: item.storedState,
      note: note.trim() || null,
      ownerEmail: item.ownerEmail,
      ...patch,
    });
  const late = LATE[item.lateness];
  const ownerOptions = [
    { value: "", label: "No owner" },
    ...staff.map((s) => ({ value: s.email, label: s.name, keywords: s.email })),
  ];
  return (
    <li className="grid gap-2 py-2.5 md:grid-cols-[3rem_1fr_11rem_12rem] md:items-start">
      <span className="font-mono text-xs text-muted-foreground">
        {item.key}
      </span>
      <div className="space-y-1">
        <div className="text-sm">{item.label}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{item.ownerRole}</span>
          <span>
            · {item.required === "R" ? "needed for Ready" : "needed for Day 30"}
          </span>
          {item.autoDone ? (
            <StatusPill tone="outcome" size="sm" label="AV saw it" />
          ) : item.auto ? (
            <span>· AV ticks this when it sees it</span>
          ) : null}
          {item.state === "waiting" && item.waitingSince ? (
            <span>· asked {formatDateShort(item.waitingSince)}</span>
          ) : null}
          {item.state !== "done" && item.state !== "not_needed" ? (
            <span>· due {formatDateShort(item.dueDate)}</span>
          ) : null}
          {late ? (
            <StatusPill
              tone={late.tone}
              size="sm"
              label={late.label(item.lateDays)}
            />
          ) : null}
        </div>
        <Input
          className="h-8 text-xs"
          value={note}
          disabled={disabled}
          placeholder={
            item.state === "not_needed" ? "Why it is not needed" : "Note"
          }
          aria-label={`Note for ${item.key}`}
          onChange={(e) => setNote(e.target.value)}
          onBlur={() => {
            if ((item.note ?? "") !== note.trim())
              save({ note: note.trim() || null });
          }}
        />
      </div>
      <Select
        value={item.state}
        disabled={disabled}
        onValueChange={(v) => save({ state: v as ItemState })}
      >
        <SelectTrigger className="h-8" aria-label={`State of ${item.key}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {/* AV ticked it: a person can still say it is not needed. */}
          {ITEM_STATES.filter(
            (s) => !item.autoDone || s === "done" || s === "not_needed",
          ).map((s) => (
            <SelectItem key={s} value={s}>
              {STATE_LABEL[s]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Combobox
        options={ownerOptions}
        value={item.ownerEmail ?? ""}
        disabled={disabled}
        placeholder="No owner"
        searchPlaceholder="Find a person"
        buttonClassName="h-8"
        onValueChange={(v) => save({ ownerEmail: v || null })}
      />
    </li>
  );
}

function StartOnboarding({
  staff,
  busy,
  onStart,
}: {
  staff: Staff[];
  busy: boolean;
  onStart: (b: {
    template: OnboardingTemplate;
    leadEmail: string | null;
  }) => void;
}) {
  const [template, setTemplate] = useState<OnboardingTemplate>("full");
  const [lead, setLead] = useState("");
  return (
    <div className="space-y-3 rounded-card border border-border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">
          This client is not being onboarded
        </h3>
        <p className="text-sm text-muted-foreground">
          Start the onboarding checklist: owners, due dates and the items AV
          ticks itself.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-muted-foreground">Checklist</span>
          <Select
            value={template}
            onValueChange={(v) => setTemplate(v as OnboardingTemplate)}
          >
            <SelectTrigger className="h-9 w-80" aria-label="Checklist">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ONBOARDING_TEMPLATES.map((t) => (
                <SelectItem key={t} value={t}>
                  {TEMPLATE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <div className="space-y-1 text-sm">
          <span className="block text-muted-foreground">Account lead</span>
          <Combobox
            options={staff.map((s) => ({
              value: s.email,
              label: s.name,
              keywords: s.email,
            }))}
            value={lead}
            placeholder="Pick a person"
            searchPlaceholder="Find a person"
            buttonClassName="h-9 w-64"
            onValueChange={setLead}
          />
        </div>
        <Button
          disabled={busy}
          onClick={() => onStart({ template, leadEmail: lead || null })}
        >
          Start onboarding
        </Button>
      </div>
    </div>
  );
}
