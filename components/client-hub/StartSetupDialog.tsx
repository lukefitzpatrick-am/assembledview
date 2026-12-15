"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Combobox, ComboboxModalProvider } from "@/components/ui/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ONBOARDING_TEMPLATES,
  TEMPLATE_LABEL,
  type OnboardingTemplate,
} from "@/lib/clientOnboarding/template";

type Staff = { email: string; name: string };

/**
 * Start set-up (CC1, Q530): the client is saved at once with its name and code,
 * status Setting up, and its Onboarding tab opens. Everything else is filled in
 * from there, in any order. CC2: a won opportunity posts to its own endpoint,
 * with the opportunity's name and owner filled in.
 */
export function StartSetupDialog({
  endpoint = "/api/clients/setup",
  triggerLabel = "Start set-up",
  defaultName = "",
  defaultLead = "",
  defaultOpen = false,
}: {
  endpoint?: string;
  triggerLabel?: string;
  defaultName?: string;
  defaultLead?: string;
  /** Opens at once, e.g. straight after an opportunity is saved as Won. */
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [name, setName] = useState(defaultName);
  const [code, setCode] = useState("");
  const [lead, setLead] = useState(defaultLead);
  const [template, setTemplate] = useState<OnboardingTemplate>("full");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || staff.length > 0) return;
    fetch("/api/clients/setup", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : { staff: [] }))
      .then((json: { staff?: Staff[] }) => setStaff(json.staff ?? []))
      .catch(() => setStaff([]));
  }, [open, staff.length]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, code, template, leadEmail: lead || null }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        slug?: string | null;
      };
      if (!res.ok) return setError(json.error ?? "Not saved. Try again.");
      setOpen(false);
      if (json.slug)
        router.push(`/client/${encodeURIComponent(json.slug)}?tab=onboarding`);
      else router.refresh();
    } catch {
      setError("Not saved. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Start a new client set-up</DialogTitle>
          <DialogDescription>
            Saves the client now with status Setting up. Details, fees, contract
            and Teams follow on its Onboarding tab.
          </DialogDescription>
        </DialogHeader>
        <ComboboxModalProvider>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="setup-name">Client name</Label>
              <Input
                id="setup-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="setup-code">Client code</Label>
              <Input
                id="setup-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toLowerCase())}
                aria-describedby="setup-code-hint"
              />
              <p id="setup-code-hint" className="text-xs text-muted-foreground">
                3 to 8 lower case letters. It names the Team and every MBA.
              </p>
            </div>
            <div className="space-y-1">
              <Label>Account lead</Label>
              <Combobox
                options={staff.map((s) => ({
                  value: s.email,
                  label: s.name,
                  keywords: s.email,
                }))}
                value={lead}
                placeholder="Pick a person"
                searchPlaceholder="Find a person"
                onValueChange={setLead}
              />
            </div>
            <div className="space-y-1">
              <Label>Checklist</Label>
              <Select
                value={template}
                onValueChange={(v) => setTemplate(v as OnboardingTemplate)}
              >
                <SelectTrigger aria-label="Checklist">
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
            </div>
            {error ? (
              <p role="alert" className="text-sm text-status-critical-fg">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button
                disabled={busy || !name.trim() || !code.trim()}
                onClick={() => void start()}
              >
                Start set-up
              </Button>
            </div>
          </div>
        </ComboboxModalProvider>
      </DialogContent>
    </Dialog>
  );
}
