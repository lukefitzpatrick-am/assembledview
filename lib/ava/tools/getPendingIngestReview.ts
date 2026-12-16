import { issuePreview } from "./previewToken"
import type AvaTool from "./types"
import { lookupIngestStage, patchIngestStageReview } from "@/lib/mediaplans/ingest/ingestStageStore.server"
import {
  formatIngestConfirmedBlock,
  summariseIngestReview,
} from "@/lib/mediaplans/ingest/summariseIngestReview"
import {
  applyIngestReviewAnswers,
  formatFilteredUnusedMappingLine,
  formatUnmatchedNonCardFieldsLine,
  listFilteredUnusedMappingProposals,
  listOpenIngestReviewQuestions,
  outstandingIngestLabels,
  questionsToEmit,
  TAB_QUESTION_ID,
  type IngestQuestionAnswer,
} from "@/lib/mediaplans/ingest/ingestReviewQuestions"
import { parseMiAnswerMessage } from "@/lib/ava/chatInterviewQuestion"
import { pickStagedIngestTab } from "@/lib/mediaplans/ingest/pickIngestTab.server"

function answersFrom(input: Record<string, unknown>): IngestQuestionAnswer[] {
  if (!Array.isArray(input.answers)) return []
  return input.answers.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return []
    const row = value as Record<string, unknown>
    const questionId = typeof row.questionId === "string" ? row.questionId.trim() : ""
    const response = typeof row.answer === "string" ? row.answer : ""
    if (!questionId || !response.trim()) return []
    const tagged = parseMiAnswerMessage(response)
    if (tagged) return [{ questionId: tagged.questionId, answer: tagged.answer }]
    return [{ questionId, answer: response.trim() }]
  })
}

export const getPendingIngestReviewTool: AvaTool = {
  definition: {
    name: "get_pending_ingest_review",
    description:
      "Read the staged publisher-schedule ingest review. Returns a parity report (totals, line counts, green vs discrepancy, empty fields) plus question cards. Echo the report; ask only via the cards. Pass prior card answers as answers to accumulate mapping and discrepancy resolutions. Does not invent figures.",
    input_schema: {
      type: "object",
      properties: {
        answers: {
          type: "array",
          description:
            "Prior question-card answers ([mi:questionId] answer). Accumulates into the staged mapping.",
          items: {
            type: "object",
            properties: {
              questionId: { type: "string" },
              answer: { type: "string" },
            },
            required: ["questionId", "answer"],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    const stageId = context.pendingIngest?.stageId?.trim()
    if (!stageId) {
      return {
        content:
          "There's no schedule attached in this chat. Drop the xlsx here and I'll review it.",
        isError: true,
      }
    }
    const looked = await lookupIngestStage(stageId)
    if (!looked.ok) {
      if (looked.reason === "expired") {
        return {
          content:
            "That schedule review isn't available — it was only held for 24 hours. That's not something you did. Attach the file again and I'll pick it up.",
          isError: true,
          ingestStageMissing: true,
        }
      }
      return {
        content:
          "That schedule review isn't available. That's not something you did. Attach the file again and I'll pick it up.",
        isError: true,
        ingestStageMissing: true,
      }
    }

    const body =
      input !== null && typeof input === "object" && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {}
    let incoming = answersFrom(body)
    let review = looked.staged.review
    let changed: string[] = []
    // Q759: the tab card re-reads the stored file with that one tab, before any other answer.
    const tabAnswer = incoming.find((a) => a.questionId === TAB_QUESTION_ID)
    if (tabAnswer) {
      incoming = incoming.filter((a) => a !== tabAnswer)
      // A repeated answer for the tab already read must not re-read the file (that would drop review decisions).
      const already = review.picked_sheet_name?.trim() === tabAnswer.answer.trim()
      if (!already) {
        const picked = await pickStagedIngestTab(stageId, tabAnswer.answer)
        if (picked.ok) {
          review = picked.review
          changed.push(`Reading the "${tabAnswer.answer.trim()}" tab.`)
        } else {
          // Re-show the tab card so the person can still pick in chat.
          review = {
            ...review,
            ava_chat: {
              ...review.ava_chat,
              emittedQuestionIds: (review.ava_chat?.emittedQuestionIds ?? []).filter((id) => id !== TAB_QUESTION_ID),
            },
          }
          changed.push(picked.error)
        }
      }
    }
    if (incoming.length > 0) {
      const changedBy = context.userEmail?.trim()
      if (!changedBy) {
        return {
          content:
            "I can't save mapping changes without knowing who you are. Reload and try again.",
          isError: true,
        }
      }
      const applied = await applyIngestReviewAnswers(review, incoming, {
        changedBy,
        stageId,
      })
      review = applied.review
      changed = [...changed, ...applied.changed]
      await patchIngestStageReview(stageId, review)
    }

    const summary = summariseIngestReview(review, {
      stageId,
      fileName: context.pendingIngest?.fileName ?? looked.staged.fileName,
      mbaNumber: context.mbaNumber,
    })
    const questionCtx = {
      mbaNumber: context.mbaNumber,
      mbaNumbers: context.mbaNumbers,
    }
    const open = listOpenIngestReviewQuestions(review, questionCtx)
    const emit = questionsToEmit(open, review.ava_chat?.emittedQuestionIds)
    if (emit.emittedQuestionIds.join("\0") !== (review.ava_chat?.emittedQuestionIds ?? []).join("\0")) {
      review = {
        ...review,
        ava_chat: {
          ...review.ava_chat,
          emittedQuestionIds: emit.emittedQuestionIds,
        },
      }
      await patchIngestStageReview(stageId, review)
    }

    const followUp = incoming.length > 0 || Boolean(tabAnswer)
    const confirmed = formatIngestConfirmedBlock(summary, review)
    const unusedLine = formatFilteredUnusedMappingLine(
      listFilteredUnusedMappingProposals(review),
    )
    const nonCardLine = formatUnmatchedNonCardFieldsLine(review)
    const extras = [unusedLine, nonCardLine].filter(Boolean).join("\n")
    let content = extras ? `${confirmed}\n\n${extras}` : confirmed
    if (followUp) {
      const lines: string[] = []
      if (changed.length > 0) lines.push(changed.join(" "))
      const still = outstandingIngestLabels(open)
      if (still.length > 0) {
        lines.push(
          still.length === 1
            ? "One thing still open."
            : `${still.length} things still open.`,
        )
      } else {
        lines.push("Nothing else is outstanding. Confirm in chat and I'll write it in.")
      }
      content = lines.join("\n")
    }

    issuePreview(context, "ingest", stageId)
    return {
      content,
      isError: false,
      ...(emit.questions.length > 0 ? { questions: emit.questions } : {}),
    }
  },
}
