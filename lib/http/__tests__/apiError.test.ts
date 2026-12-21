import { describe, expect, it } from "vitest"

import { EDIT_CLIENT_FIELD_LABELS } from "@/lib/clients/editClientFormSchema"

import { columnOfParameter, describeError, loggableCause, newErrorRef } from "../apiError"
import { apiFailureFromBody, failureText, fieldErrorsOnForm } from "../readApiError"

/** The live Humanforce save (21 Dec): Drizzle wraps postgres-js 22P02 on $12 = keyphone. */
function humanforceError() {
  const cause = Object.assign(new Error('invalid input syntax for type bigint: "+61 477 011 082"'), {
    name: "PostgresError",
    code: "22P02",
    where: "unnamed portal parameter $12 = '...'",
  })
  return Object.assign(
    new Error(
      'Failed query: update "clients" set "mp_client_name" = $1, "keyphone" = $12, "billingphone" = $16 where "clients"."id" = $46\nparams: Humanforce,+61 477 011 082,lieschken@humanforce.com',
    ),
    {
      name: "DrizzleQueryError",
      query: 'update "clients" set "mp_client_name" = $1, "keyphone" = $12, "billingphone" = $16 where "clients"."id" = $46',
      cause,
    },
  )
}

const clientCtx = { labels: EDIT_CLIENT_FIELD_LABELS, fieldNames: { mp_client_name: "clientname_input" } }

describe("describeError", () => {
  it("names the field Brad got wrong, says what to do and that nothing saved", () => {
    const out = describeError(humanforceError(), clientCtx)
    expect(out.status).toBe(400)
    expect(out.code).toBe("invalid_value")
    expect(out.field).toBe("keyphone")
    expect(out.message).toBe(
      "Key contact phone isn't in a form the app can store. Use digits only, with no spaces, letters or symbols. Nothing was saved.",
    )
    expect(out.fieldErrors?.keyphone).toMatch(/^This isn't in a form the app can store\./)
  })

  it("never echoes the typed value, SQL or params", () => {
    const out = describeError(humanforceError(), clientCtx)
    expect(JSON.stringify(out)).not.toMatch(/477|humanforce|update|clients/i)
  })

  it("maps a column whose form field has another name", () => {
    const error = Object.assign(new Error("null value"), { code: "23502", column_name: "mp_client_name" })
    const out = describeError(error, clientCtx)
    expect(out.field).toBe("clientname_input")
    expect(out.message).toBe("Client Name is empty. Fill it in and save again. Nothing was saved.")
  })

  it("a duplicate names the field, not the value", () => {
    const error = Object.assign(new Error("duplicate key"), { code: "23505", detail: "Key (mbaidentifier)=(HUMFOR) already exists." })
    const out = describeError(error, clientCtx)
    expect(out.status).toBe(409)
    expect(out.fieldErrors).toEqual({ mbaidentifier: "Already used by another record. Choose a different one." })
    expect(out.message).not.toContain("HUMFOR")
  })

  it("too long text gives the limit", () => {
    const error = Object.assign(new Error("value too long for type character varying(50)"), { code: "22001" })
    expect(describeError(error, clientCtx).message).toBe(
      "One of the text fields is too long. Keep it to 50 characters or fewer. Nothing was saved.",
    )
  })

  it("an unlabelled column is not shown by its raw name", () => {
    const error = Object.assign(new Error("null value"), { code: "23502", column_name: "internal_flag" })
    const out = describeError(error, clientCtx)
    expect(out.message).toBe("A required field is empty. Fill it in and save again. Nothing was saved.")
    expect(out.fieldErrors).toBeUndefined()
  })

  it("a lock conflict says try again", () => {
    const out = describeError(Object.assign(new Error("deadlock"), { code: "40P01" }))
    expect(out).toMatchObject({ status: 409, code: "try_again" })
  })

  it("a missing migration says an update is waiting", () => {
    expect(describeError(Object.assign(new Error("x"), { code: "42P01" })).code).toBe("database_update_needed")
  })

  it("Snowflake trouble is delivery data, and a read has no saved line", () => {
    const out = describeError(new Error("[snowflake] connect timeout after ~20001ms"), { saved: "read" })
    expect(out.message).toBe("Delivery data is slow or unavailable right now. Try again in a minute.")
  })

  it("an AVA set-up fault (the 15 Dec tool_choice error) is ava_setup", () => {
    const error = Object.assign(new Error('400 {"type":"error","error":{"type":"invalid_request_error"}}'), {
      status: 400,
      requestID: "req_1",
    })
    expect(describeError(error).code).toBe("ava_setup")
  })

  it("AVA busy is ava_busy", () => {
    expect(describeError(Object.assign(new Error("Overloaded"), { status: 529, requestID: "r" })).code).toBe("ava_busy")
  })

  it("more than one write says some changes may have saved", () => {
    expect(describeError(new Error("boom"), { saved: "unknown" }).message).toContain("Some of your changes may have saved.")
  })

  it("anything else is generic and never shows its own text", () => {
    const out = describeError(new Error("TypeError: cannot read x of undefined"))
    expect(out.code).toBe("unexpected")
    expect(out.message).not.toContain("undefined")
  })
})

describe("columnOfParameter", () => {
  it("reads a one-row insert", () => {
    expect(columnOfParameter('insert into "clients" ("mp_client_name", "keyphone") values ($1, $2)', "parameter $2 = '...'")).toBe(
      "keyphone",
    )
  })
  it("does not confuse $1 with $12", () => {
    expect(columnOfParameter('update "t" set "a" = $12, "b" = $1', "parameter $1 = '...'")).toBe("b")
  })
})

describe("loggableCause", () => {
  it("keeps the error type and code, drops the query, params and quoted values", () => {
    const text = loggableCause(humanforceError())
    expect(text).toContain("DrizzleQueryError: Failed query")
    expect(text).toContain("PostgresError 22P02: invalid input syntax for type bigint: …")
    expect(text).not.toMatch(/477|lieschken|Humanforce/)
  })
})

describe("newErrorRef", () => {
  it("is six readable characters", () => {
    expect(newErrorRef()).toMatch(/^[2-9A-HJ-NP-Z]{6}$/)
  })
})

describe("apiFailureFromBody", () => {
  it("reads the plain words, reference, field errors and admin detail", () => {
    const failure = apiFailureFromBody(
      400,
      { error: "Key contact phone isn't valid. Nothing was saved.", code: "invalid_value", ref: "7F3KQ2", fieldErrors: { keyphone: "Bad", empty: "" }, detail: "Ref 7F3KQ2" },
      "fallback",
    )
    expect(failure).toMatchObject({ code: "invalid_value", ref: "7F3KQ2", fieldErrors: { keyphone: "Bad" }, detail: "Ref 7F3KQ2" })
    expect(failureText(failure)).toBe("Key contact phone isn't valid. Nothing was saved. Ref 7F3KQ2")
  })

  it("reads Zod's string arrays", () => {
    expect(apiFailureFromBody(400, { error: "invalid_body", fieldErrors: { name: ["Required"] } }, "x").fieldErrors).toEqual({ name: "Required" })
  })

  it("a bare code in error falls back to message, then to the caller's words", () => {
    expect(apiFailureFromBody(500, { error: "approve_failed", message: "Plain words." }, "x").message).toBe("Plain words.")
    expect(apiFailureFromBody(500, { error: "approve_failed" }, "Fallback words.").message).toBe("Fallback words.")
    expect(apiFailureFromBody(500, null, "Fallback words.").message).toBe("Fallback words.")
  })

  it("an expired sign-in says so", () => {
    expect(apiFailureFromBody(401, { error: "Unauthorized" }, "x").message).toBe("Unauthorized")
    expect(apiFailureFromBody(401, null, "x").message).toMatch(/sign-in has expired/)
  })
})

describe("review fixes", () => {
  it("a missing Anthropic key is a set-up fault", () => {
    const e = new Error("Could not resolve authentication method. Expected either apiKey or authToken to be set.")
    expect(describeError(e, { saved: "read" }).code).toBe("ava_setup")
  })

  it("app text is kept with the saved line; a code fault never shows", () => {
    expect(describeError(new Error("That task is archived"), { appErrorText: true }).message).toBe("That task is archived. Nothing was saved.")
    const fault = describeError(new TypeError("Cannot read properties of undefined (reading 'id')"), { appErrorText: true })
    expect(fault.code).toBe("unexpected")
    expect(fault.message).not.toMatch(/Cannot read/)
  })

  it("field errors go to fields the form has, the first with the Ref", () => {
    const failure = { fieldErrors: { keyphone: "This isn't in a form the app can store.", nothere: "x" }, ref: "7F3KQ2" }
    expect(fieldErrorsOnForm(failure, ["keyphone"])).toEqual({ keyphone: "This isn't in a form the app can store. Nothing was saved. Ref 7F3KQ2" })
    expect(fieldErrorsOnForm(failure, ["other"])).toEqual({})
  })
})
