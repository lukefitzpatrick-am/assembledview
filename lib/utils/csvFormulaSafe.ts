/**
 * CSV formula guard (security L14). A cell starting with = + - @, a tab or a
 * carriage return is run as a formula by Excel and Sheets, so it gets a
 * leading apostrophe. Plain numbers and money ("-1,234.56", "-$12.00",
 * "-12%") are left as they are so totals still add up.
 */
const FORMULA_START = /^[=+\-@\t\r]/
const PLAIN_NUMBER = /^[+-]?\$?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?%?$/

export function csvFormulaSafe(value: string): string {
  if (!FORMULA_START.test(value) || (PLAIN_NUMBER.test(value) && /\d/.test(value))) return value
  return `'${value}`
}
