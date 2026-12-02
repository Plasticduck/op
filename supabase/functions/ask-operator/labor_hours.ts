// Labor hours in Operator AI come from iSolved only (Kevan, 2026-12-02). Site
// Performance's hours come from SiteWatch and don't match iSolved's, and answers
// showing both confused people. get_site_performance leaves its hours out
// (buildPerf), and this keeps run_sql from reading them out of
// site_performance_days, the one table that has them. Cars per hour and labor %
// stay: they're Site Performance's own figures.

const USES_TABLE = /\bsite_performance_days\b/i

// Why a query is refused, or null. Looks at the SQL itself, not its text literals
// or comments, so interval '24 hours' is fine. cars_per_hour is its own word.
export function siteWatchHoursRefusal(query: string): string | null {
  if (!USES_TABLE.test(query)) return null
  const sql = query.replace(/'(?:[^']|'')*'/g, "''").replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
  if (!/\bhours\b/i.test(sql)) return null
  return 'site_performance_days hours are SiteWatch hours and are not used here: labor hours come from iSolved only (isolved_labor, when offered). ' +
    'Leave hours out of this query. For cars per hour over several days use ' +
    'sum(cars) filter (where cars_per_hour > 0) / nullif(sum(cars / cars_per_hour) filter (where cars_per_hour > 0), 0).'
}

// A select * (or row_to_json) still carries the column: take it out of the rows.
export function withoutHours<T>(query: string, rows: T[]): T[] {
  return USES_TABLE.test(query) ? (strip(rows) as T[]) : rows
}
function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'hours').map(([k, x]) => [k, strip(x)]))
}

// For a Mighty Wash login without the iSolved tools (the shared office login, employees).
export const NO_ISOLVED_HOURS_NOTE =
  'Labor hours come from iSolved only, and iSolved is not available on this login. If asked for labor hours, hours worked or staffing hours, say that in one sentence. Do not give them from any other source or work them out from cars per hour, labor % or labor cost. Cars per hour and labor % themselves are fine to report.'

// The rule inside the iSolved note.
export const ISOLVED_ONLY =
  "iSolved is the only source of labor hours: never give SiteWatch (Site Performance), FlexWash or Operator time clock hours beside iSolved's or in place of them, and never work hours out from cars per hour, labor % or labor cost. Hours in an earlier answer may be SiteWatch's, so pull them again from iSolved. Use FlexWash time clock hours only when the user asks for FlexWash by name. Cars per hour and labor % are Site Performance's own figures: report them as given, and don't recompute them from iSolved hours unless asked."
