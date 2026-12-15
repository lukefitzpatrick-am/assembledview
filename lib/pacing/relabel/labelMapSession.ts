import "server-only"

import type snowflake from "snowflake-sdk"

import { sessionExecuteRows, sessionExecuteVoid } from "@/lib/snowflake/snowflakeSession"
import type { LabelMapSql } from "./labelMapActive"

/** `LabelMapSql` over an open Snowflake session (the caller's transaction). */
export function labelMapSqlForSession(session: snowflake.Connection): LabelMapSql {
  return {
    rows: <T = Record<string, unknown>>(sqlText: string, binds: unknown[]) =>
      sessionExecuteRows<T>(session, sqlText, binds),
    exec: (sqlText: string, binds: unknown[]) => sessionExecuteVoid(session, sqlText, binds),
  }
}
