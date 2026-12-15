"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

import { Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import { StatusPill } from "@/components/ui/status-pill"
import { openAvaChat } from "@/lib/assistantBridge"
import { formatHomeStartDay } from "@/lib/dashboard/homeBrief"
import { clientFeatureOn } from "@/lib/features/client"
import { shapeMyDay, type MyDay, type MyDayPart } from "@/lib/dashboard/myDay"

const LINK = "text-sm font-semibold text-foreground underline-offset-4 hover:underline"

function Unavailable({ part }: { part: MyDayPart<unknown> }) {
  return part.ok ? null : <p className="text-sm text-muted-foreground">{part.note}</p>
}

/** R9 "My day" (switch ava_home_brief): the person's tasks, Data quality items and month end. Read only. */
export function HomeMyDay() {
  const [day, setDay] = useState<MyDay | "loading" | "error">("loading")

  useEffect(() => {
    const stop = new AbortController()
    fetch("/api/ava/my-priorities", { signal: stop.signal })
      .then(async (res) => setDay(res.ok ? shapeMyDay(await res.json()) : "error"))
      .catch(() => {
        if (!stop.signal.aborted) setDay("error")
      })
    return () => stop.abort()
  }, [])

  return (
    <div className="rounded-card bg-card p-5 lg:col-span-12">
      <Section
        title="My day"
        actions={
          <Button type="button" size="sm" variant="ghost" onClick={() => openAvaChat({ message: "What should I do today?" })}>
            Ask Ava
          </Button>
        }
      >
        {day === "loading" ? (
          <p className="text-sm text-muted-foreground">Loading your day.</p>
        ) : day === "error" ? (
          <p className="text-sm text-muted-foreground">My day could not be loaded.</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold text-foreground">Tasks due this week</p>
                <Link href="/tasks" className={LINK}>Open tasks</Link>
              </div>
              <Unavailable part={day.tasks} />
              {day.tasks.ok && day.tasks.value.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing due in the next 7 days.</p>
              ) : null}
              {day.tasks.ok ? (
                <ul className="flex flex-col gap-2">
                  {day.tasks.value.rows.map((task) => (
                    <li key={task.id} className="flex items-baseline justify-between gap-3">
                      <Link href={task.href} className="min-w-0 truncate text-sm text-foreground hover:underline">
                        {task.title}
                      </Link>
                      {task.overdue ? (
                        <StatusPill tone="critical" label="Overdue" size="sm" />
                      ) : (
                        <span className="num shrink-0 text-[13px] text-muted-foreground">{formatHomeStartDay(task.due)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
              {day.tasks.ok && day.tasks.value.total > day.tasks.value.rows.length ? (
                <p className="text-[13px] text-muted-foreground">
                  {day.tasks.value.total - day.tasks.value.rows.length} more in Tasks.
                </p>
              ) : null}
            </div>

            {/* Q521: the plan problems list is hidden for now, so is its count. */}
            {clientFeatureOn("data_quality_plan_list") ? (
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-semibold text-foreground">My data quality items</p>
                  <Link href="/data-quality/queue" className={LINK}>Open queue</Link>
                </div>
                <Unavailable part={day.dataQuality} />
                {day.dataQuality.ok ? (
                  <p className="num text-2xl font-semibold text-foreground">{day.dataQuality.value.open}</p>
                ) : null}
              </div>
            ) : null}

            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold text-foreground">Month end</p>
                <Link href="/finance/invoicing" className={LINK}>Open invoicing</Link>
              </div>
              <Unavailable part={day.monthEnd} />
              {day.monthEnd.ok ? (
                <p className="text-sm text-foreground">
                  {day.monthEnd.value.monthLabel}: <span className="num font-semibold">{day.monthEnd.value.ready}</span> ready to send,{" "}
                  <span className="num font-semibold">{day.monthEnd.value.held}</span> held above plan.
                </p>
              ) : null}
            </div>
          </div>
        )}
      </Section>
    </div>
  )
}
