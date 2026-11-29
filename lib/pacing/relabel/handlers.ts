import "server-only"

import { NextResponse } from "next/server"

import { createTask } from "@/lib/codex/repo"
import { sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { isMarkerApplied } from "@/lib/db/markers"
import { isFeatureOn } from "@/lib/features/server"
import { parseMbaNumberFromLineItemId } from "@/lib/mediaplan/lineItemIds"
import { querySnowflake } from "@/lib/snowflake/query"
import { RelabelApplyError } from "./applyGuard"
import { applyRelabel } from "./apply"
import { loadClientAliasOffer, saveClientAlias } from "./clientAlias"
import { listRelabelDrift, type RelabelDriftFinding } from "./listRelabelDrift"
import {
  notifyRelabel,
  relabelNotifyFromPreview,
  relabelNotifyFromRow,
  type RelabelNotifyDeps,
} from "./notify"
import { previewRelabel, type PreviewRelabelArgs } from "./preview"
import { lookupPublishedPlanLine } from "./publishedLine"
import { canRevertRelabel } from "./shared/relabelPageUrl"
import {
  RelabelRepoError,
  assertRelabelTablesAvailable,
  getRelabel,
  insertBlocked,
  insertLog,
  listRelabels,
  type DeliveryRelabelRow,
  type ListRelabelsFilters,
} from "./repo"
import { queryActiveLabelMap } from "./entity"
import { RelabelRevertError, RELABEL_REVERT_EXPIRED_MESSAGE, revertRelabel } from "./revert"
import { buildApplyLogPayload } from "./applyGuard"
import { describeRelabelWrites } from "./shared/describeWrites"
import type { ClientAliasOffer, RelabelPreview, RelabelQueryFn } from "./shared/types"

export type RelabelHandlerDeps = {
  previewRelabel: typeof previewRelabel
  applyRelabel: typeof applyRelabel
  revertRelabel: typeof revertRelabel
  listRelabels: typeof listRelabels
  getRelabel: typeof getRelabel
  insertLog: typeof insertLog
  insertBlocked: typeof insertBlocked
  assertRelabelTablesAvailable: typeof assertRelabelTablesAvailable
  lookupPublishedLine: typeof lookupPublishedPlanLine
  query: RelabelQueryFn
  notify: typeof notifyRelabel
  notifyIo: RelabelNotifyDeps
  listRelabelDrift?: typeof listRelabelDrift
  /** S5b: the "Save as a client alias" tick. Absent reads as switch off. */
  clientAlias?: {
    isOn: () => Promise<boolean>
    loadOffer: (preview: RelabelPreview) => Promise<ClientAliasOffer>
    save: (clientId: number, alias: string) => Promise<boolean>
    /** C-431: may the relabel log take `alias_save` (marker 0124)? Absent reads as no. */
    canLog?: () => Promise<boolean>
  }
}

const defaultQuery: RelabelQueryFn = async (sql, binds) => {
  return querySnowflake<Record<string, unknown>>(sql, binds ?? [], { label: "pacing-relabel" })
}

export function defaultRelabelHandlerDeps(): RelabelHandlerDeps {
  return {
    previewRelabel,
    applyRelabel,
    revertRelabel,
    listRelabels,
    getRelabel,
    insertLog,
    insertBlocked,
    assertRelabelTablesAvailable,
    lookupPublishedLine: lookupPublishedPlanLine,
    query: defaultQuery,
    notify: notifyRelabel,
    notifyIo: {
      createTask: async (input) => createTask(input),
      sendHtmlEmail,
    },
    listRelabelDrift,
    clientAlias: {
      isOn: () => isFeatureOn("client_alias_on_relabel"),
      loadOffer: (preview) =>
        loadClientAliasOffer(preview, (sql, binds) =>
          querySnowflake<Record<string, unknown>>(sql, binds ?? [], { label: "pacing-relabel-alias", timeoutMs: 10_000 }),
        ),
      save: (clientId, alias) => saveClientAlias(clientId, alias),
      canLog: () => isMarkerApplied("0124_relabel_log_alias_save"),
    },
  }
}

/** S5b: the alias offer when the switch is on, else null. A failed read is offered as refused, never thrown. */
async function clientAliasOfferIfOn(preview: RelabelPreview, deps: RelabelHandlerDeps): Promise<ClientAliasOffer | null> {
  if (!deps.clientAlias || !(await deps.clientAlias.isOn())) return null
  try {
    return await deps.clientAlias.loadOffer(preview)
  } catch (err) {
    console.error("[api/pacing/relabels] client alias offer failed", err)
    return {
      campaignName: "",
      clientId: null,
      clientName: null,
      refusal: "Could not check this name against other clients and their delivery just now, so it cannot be saved. Preview again to retry.",
    }
  }
}

function unavailable(err: unknown): NextResponse | null {
  if (err instanceof RelabelRepoError && err.code === "UNAVAILABLE") {
    return NextResponse.json({ error: "unavailable", message: err.message }, { status: 503 })
  }
  return null
}

function previewPayload(preview: RelabelPreview): Record<string, unknown> {
  return {
    channel: preview.channel,
    platformEntityId: preview.platformEntityId,
    entityName: preview.entityName,
    lineItemId: preview.lineItemId,
    mbaNumber: preview.mbaNumber,
    rowsMoving: preview.rowsMoving,
    spendMoving: preview.spendMoving,
    warnings: preview.warnings,
    blocks: preview.blocks,
    state: preview.state,
  }
}

export async function runRelabelList(
  filters: ListRelabelsFilters,
  deps: RelabelHandlerDeps = defaultRelabelHandlerDeps(),
): Promise<NextResponse> {
  try {
    await deps.assertRelabelTablesAvailable()
    const relabels = await deps.listRelabels(filters)
    let drift: RelabelDriftFinding[] = []
    try {
      drift = (await (deps.listRelabelDrift ?? listRelabelDrift)()) ?? []
    } catch (err) {
      console.error("[api/pacing/relabels] drift list failed", err)
    }
    return NextResponse.json({ relabels, drift })
  } catch (err) {
    const soft = unavailable(err)
    if (soft) return soft
    console.error("[api/pacing/relabels] GET list failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export async function runRelabelGet(
  id: number,
  deps: RelabelHandlerDeps = defaultRelabelHandlerDeps(),
): Promise<NextResponse> {
  try {
    await deps.assertRelabelTablesAvailable()
    const relabel = await deps.getRelabel(id)
    if (!relabel) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    return NextResponse.json({ relabel })
  } catch (err) {
    const soft = unavailable(err)
    if (soft) return soft
    console.error("[api/pacing/relabels] GET id failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export async function runRelabelPreview(
  args: PreviewRelabelArgs,
  actorEmail: string,
  deps: RelabelHandlerDeps = defaultRelabelHandlerDeps(),
): Promise<NextResponse> {
  try {
    await deps.assertRelabelTablesAvailable()
    const preview = await deps.previewRelabel(args, {
      query: deps.query,
      lookupPublishedLine: deps.lookupPublishedLine,
      lookupActiveLabelMap: (lookup) => queryActiveLabelMap(lookup, deps.query),
    })
    await deps.insertLog({
      relabelId: null,
      action: "preview",
      actorEmail,
      payload: previewPayload(preview),
    })
    const clientAlias = await clientAliasOfferIfOn(preview, deps)
    return NextResponse.json({ preview, ...(clientAlias ? { clientAlias } : {}) })
  } catch (err) {
    const soft = unavailable(err)
    if (soft) return soft
    console.error("[api/pacing/relabels] POST preview failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

export async function runRelabelApply(
  args: PreviewRelabelArgs & {
    reason: string
    acknowledgeWarnings?: boolean
    saveAsRequest?: boolean
    /** S5b: save the entity's campaign name as the target client's alias after the apply. */
    saveClientAlias?: boolean
  },
  actorEmail: string,
  deps: RelabelHandlerDeps = defaultRelabelHandlerDeps(),
): Promise<NextResponse> {
  const reason = String(args.reason ?? "").trim()
  if (!reason) {
    return NextResponse.json({ error: "reason is required" }, { status: 400 })
  }

  try {
    await deps.assertRelabelTablesAvailable()
    const preview = await deps.previewRelabel(args, {
      query: deps.query,
      lookupPublishedLine: deps.lookupPublishedLine,
      lookupActiveLabelMap: (lookup) => queryActiveLabelMap(lookup, deps.query),
    })

    const writes = describeRelabelWrites(preview)
    const requestOnly = args.saveAsRequest === true || preview.blocks.length > 0
    if (requestOnly) {
      const mbaNumber =
        preview.mbaNumber ??
        parseMbaNumberFromLineItemId(preview.lineItemId)?.toLowerCase() ??
        ""
      const blocked = await deps.insertBlocked({
        channel: preview.channel,
        platformEntityId: preview.platformEntityId,
        entityName: preview.entityName,
        fromLineItemId: preview.moves[0]?.previousLineItemId ?? null,
        toLineItemId: preview.lineItemId,
        mbaNumber,
        dateFrom: preview.dateFrom,
        dateTo: preview.dateTo,
        reason,
        actorEmail,
        beforeState: buildApplyLogPayload(preview),
        applyResult: {
          blocks: preview.blocks,
          spendMoving: preview.spendMoving,
          writes,
          requested: args.saveAsRequest === true,
          preview: previewPayload(preview),
        },
      })
      await deps.notify(
        relabelNotifyFromPreview("blocked", preview, {
          relabelId: blocked.id,
          actorEmail,
          reason,
          writes,
        }),
        deps.notifyIo,
      )
      if (preview.blocks.length > 0 && args.saveAsRequest !== true) {
        return NextResponse.json(
          { error: "blocked", message: "Relabel is blocked.", relabel: blocked, preview },
          { status: 409 },
        )
      }
      return NextResponse.json({ requested: true, relabel: blocked, preview })
    }

    // S5b: a refused alias stops the apply before any write; the reason goes on the tick box.
    const alias = args.saveClientAlias ? await clientAliasOfferIfOn(preview, deps) : null
    if (alias && (alias.refusal || alias.clientId == null)) {
      return NextResponse.json(
        { error: "alias_refused", field: "saveClientAlias", message: alias.refusal ?? "The alias cannot be saved." },
        { status: 400 },
      )
    }

    const result = await deps.applyRelabel(preview, {
      reason,
      actorEmail,
      acknowledgeWarnings: args.acknowledgeWarnings,
    })
    if (preview.warnings.length > 0 && args.acknowledgeWarnings) {
      await deps.insertLog({
        relabelId: result.relabelId,
        action: "warn_ack",
        actorEmail,
        payload: { warnings: preview.warnings, reason },
      })
    }
    await deps.notify(
      relabelNotifyFromPreview("applied", preview, {
        relabelId: result.relabelId,
        actorEmail,
        reason,
        rowsMoved: result.rowsUpdated,
        spendMoved: preview.spendMoving,
        duplicatesRemoved: result.rowsDeleted,
      }),
      deps.notifyIo,
    )
    const clientAlias = alias ? await saveAliasAfterApply(alias, deps, { relabelId: result.relabelId, actorEmail }) : null
    return NextResponse.json({ result, preview, ...(clientAlias ? { clientAlias } : {}) })
  } catch (err) {
    const soft = unavailable(err)
    if (soft) return soft
    if (err instanceof RelabelApplyError) {
      const status =
        err.code === "blocked" || err.code === "no_change" || err.code === "conflict" ? 409 : 400
      return NextResponse.json({ error: err.code, message: err.message }, { status })
    }
    console.error("[api/pacing/relabels] POST apply failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}

/** S5b: the relabel is applied whatever happens here; the answer says whether the alias was saved. */
async function saveAliasAfterApply(
  alias: ClientAliasOffer,
  deps: RelabelHandlerDeps,
  who: { relabelId: number; actorEmail: string },
): Promise<{ saved: boolean; alias: string; clientName: string | null; message?: string }> {
  const base = { alias: alias.campaignName, clientName: alias.clientName }
  try {
    if (await deps.clientAlias!.save(alias.clientId!, alias.campaignName)) {
      await logAliasSave(alias, deps, who)
      return { saved: true, ...base }
    }
    return { saved: false, ...base, message: "Not saved: a client already has this alias." }
  } catch (err) {
    console.error("[api/pacing/relabels] client alias save failed", err)
    return { saved: false, ...base, message: "Not saved: the alias could not be written. The relabel is applied." }
  }
}

/** C-431 (S5b Q2 A): who saved which alias, once 0124 allows the action. The alias stays saved if this fails. */
async function logAliasSave(
  alias: ClientAliasOffer,
  deps: RelabelHandlerDeps,
  who: { relabelId: number; actorEmail: string },
): Promise<void> {
  try {
    if (!(await deps.clientAlias?.canLog?.())) return
    await deps.insertLog({
      relabelId: who.relabelId,
      action: "alias_save",
      actorEmail: who.actorEmail,
      payload: { clientId: alias.clientId, clientName: alias.clientName, alias: alias.campaignName },
    })
  } catch (err) {
    console.error("[api/pacing/relabels] alias_save log failed; the alias is saved", err)
  }
}

export async function runRelabelRevert(
  id: number,
  actorEmail: string,
  deps: RelabelHandlerDeps = defaultRelabelHandlerDeps(),
  now: Date = new Date(),
): Promise<NextResponse> {
  try {
    await deps.assertRelabelTablesAvailable()
    const before = await deps.getRelabel(id)
    if (before && !canRevertRelabel(before.createdAt, now)) {
      return NextResponse.json(
        { error: "expired", message: RELABEL_REVERT_EXPIRED_MESSAGE },
        { status: 409 },
      )
    }
    const result = await deps.revertRelabel(id, actorEmail, now)
    const after: DeliveryRelabelRow | null = before
      ? {
          ...before,
          status: "reverted",
          revertedByEmail: actorEmail,
          revertedAt: new Date().toISOString(),
        }
      : await deps.getRelabel(id)
    if (after) {
      await deps.notify(relabelNotifyFromRow("reverted", after, actorEmail), deps.notifyIo)
    }
    return NextResponse.json({ result, relabel: after })
  } catch (err) {
    const soft = unavailable(err)
    if (soft) return soft
    if (err instanceof RelabelRevertError) {
      const status = err.code === "not_found" ? 404 : 409
      return NextResponse.json({ error: err.code, message: err.message }, { status })
    }
    console.error("[api/pacing/relabels] POST revert failed", err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
}
