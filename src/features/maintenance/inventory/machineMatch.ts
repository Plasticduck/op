// Which machine a work order is about, guessed from its words. Most work orders come in
// from the field as "Ps wheel bos" or "MW#14 PS701 Wrap" with no machine named. This only
// suggests: a person taps the machine to set it.

export type MatchMachine = { id: string; name: string; type?: string | null; parent_id?: string | null }

type Side = 'DS' | 'PS'
type Hit = { types: string[] }
type Rule = { re: RegExp; not?: RegExp; pick: (t: { side: Side | null; nth: number | null }) => string[] }

const bySide = (what: string) => (t: { side: Side | null }) => (t.side ? [`${what} ${t.side}`] : [`${what} DS`, `${what} PS`])
const byNumber = (what: string) => (t: { nth: number | null }) => (t.nth === 1 || t.nth === 2 ? [`${what} ${t.nth}`] : [`${what} 1`, `${what} 2`])

// In the crew's words. The first rule that fits wins, so the more particular come first.
// The machine types are the ones MaintainX gave every site.
const RULES: Rule[] = [
  { re: /wheel\s*boss?(es)?\b/, pick: bySide('Wheel Boss') },
  { re: /gloss\s*boss?(es)?\b/, pick: bySide('Gloss Boss') },
  { re: /\btop\s*brush/, pick: byNumber('Top Brush') },
  { re: /\bvan[\s-]*high/, pick: () => ['Van High'] },
  { re: /\btruck\s*bed/, pick: () => ['Truck Bed Sensor'] },
  { re: /\bphoto\s*-?eyes?\b/, pick: () => ['Photo Eyes (Entrance)'] },
  { re: /\b70[01]\b|\bps701|\bwraps?\b|\bwrap\s*around/, not: /\b400/, pick: () => ['Wraps DS1/PS1 and DS2/PS2'] },
  { re: /\b400(?!\d)|short\s*brush/, pick: () => ['Short Brush'] },
  { re: /\bbug\b/, pick: () => ['Bug Prep Unit'] },
  { re: /\bprep\s*(gun|unit|pump|hose)|\bguns?\b|\bunloader\b/, pick: () => ['Prep Gun Unit'] },
  { re: /\bcustomer\s*air/, pick: () => ['Customer Air Comp'] },
  { re: /\b(3rd|third)\s*(air\s*)?comp/, pick: () => ['Air Compressor'] },
  { re: /\bcomp(r?ess?ors?|eressor|ressors?|s)?\b/, pick: byNumber('Air Comp') },
  { re: /\bblowers?\b|\bdryers?\b|\bmammoth/, pick: () => ['Blower Assembly'] },
  { re: /\brollers?[\s-]*up\b/, pick: () => ['Roller Up Assembly'] },
  { re: /\brollers?[\s-]*down\b/, pick: () => ['Roller Down Assembly'] },
  { re: /\bvac(uum)?s?\b.*\b(turbine|vfd|motor|producer)|\bturbine/, pick: byNumber('Vacuum Turbine') },
  { re: /\bvac(uum)?s?\b.*\b(hose|nozzle|claw|holder|boom|bag|filter)|\bmat\s*holder/, not: /\blights?\b|\bled\b/, pick: () => ['Vacuum Accessories'] },
  { re: /\bsoftener|\bbrine/, pick: () => ['Water Softener System'] },
  { re: /\bspot\s*free/, pick: () => ['Spot Free Rinse'] },
  { re: /\br\.?\s*o\.?\s*rinse/, pick: () => ['R.O. Rinse'] },
  { re: /\br\.?\s?o\.?(?=\s|$)|reverse\s*osmosis/, pick: () => ['R.O. Unit'] },
  { re: /\bhigh\s*pres+ure|\bblasters?\b|\bhp\b|\bmagnum/, pick: () => ['High Pressure Blaster'] },
  { re: /\btriple\s*foam/, pick: () => ['Triple Foam Arch', 'Hydra Flex'] },
  { re: /\bpre-?\s*soak/, pick: () => ['Presoak Arch', 'Hydra Flex'] },
  { re: /\bceramic/, pick: () => ['Ceramic Arch'] },
  { re: /\bhydra\s*-?flex/, pick: () => ['Hydra Flex'] },
  { re: /\bconveyor|\bchain\b/, not: /\bgate\b|\bgarage\b/, pick: () => ['Chain'] },
]

function sideOf(t: string): Side | null {
  const ds = /\bds\d?\b|\bdriver/.test(t)
  const ps = /\bps\d?\b|\bpassenger|\bpass\b/.test(t)
  return ds === ps ? null : ds ? 'DS' : 'PS'
}

function nthOf(t: string): number | null {
  const one = /\b(1st|first)\b|\b(brush|comp\w*|turbine|vfd)\s*#?\s*1\b|(?<!mw)(?<!mw\s?)#\s?1\s+(top|air|comp|vac)/.test(t)
  const two = /\b(2nd|second)\b|\b(brush|comp\w*|turbine|vfd)\s*#?\s*2\b|(?<!mw)(?<!mw\s?)#\s?2\s+(top|air|comp|vac)/.test(t)
  return one === two ? null : one ? 1 : 2
}

function find(text: string): Hit | null {
  const t = text.toLowerCase().replace(/[’']/g, '')
  for (const r of RULES) if (r.re.test(t) && !r.not?.test(t)) return { types: r.pick({ side: sideOf(t), nth: nthOf(t) }) }
  return null
}

// Up to two machines at the work order's site: one when its words are plain, two when they
// leave it open (a wheel boss, but not which side). Empty when nothing fits.
export function suggestMachines<M extends MatchMachine>(title: string, description: string | null | undefined, machines: readonly M[]): M[] {
  const hit = find(title) ?? (description ? find(description) : null)
  if (!hit) return []
  const top = machines.filter((m) => !m.parent_id)
  const out: M[] = []
  for (const want of hit.types) {
    const w = want.toLowerCase()
    const m = top.find((x) => x.type?.toLowerCase() === w) ?? top.find((x) => x.name.toLowerCase().endsWith(w))
    if (m && !out.includes(m)) out.push(m)
  }
  return out.slice(0, 2)
}

// "MW#14 Air Regulator", "grease night #08": the site number a work order's words give.
export function siteNumberIn(text: string): number | null {
  const m = /\b(?:mw|mighty\s*wash)\s*[#-]?\s*0*(\d{1,2})\b/i.exec(text) ?? /#\s*0*(\d{1,2})\s*$/.exec(text.trim())
  return m ? Number(m[1]) : null
}
