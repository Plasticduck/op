// node --experimental-strip-types scripts/test-employee-card.mjs
// Checks lib/employeeCard.ts: reading a card row, the Schedule grid's availability
// warning, and the chips the Employees page shows. Made-up data only.
import assert from 'node:assert/strict'
const { readCard, isEmptyCard, availabilityProblem, cardChips, availabilitySummary, weekdayOf, compactTime, windowLabel, windowHours } =
  await import('../src/lib/employeeCard.ts')

// Reading: bad weekdays, backwards windows and unknown values fall away.
const c = readCard({
  availability: { 1: { from: '07:00', to: '15:00' }, 7: { off: true }, 8: { off: true }, 2: { from: '16:00', to: '09:00' }, 3: 'busy' },
  employment: 'part_time', min_week_hours: '12', max_week_hours: 24, max_days: 3, preferred_shift: 'closer',
  also_positions: ['MSA'], can_open: false, can_close: true, notes: 'No doubles',
})
assert.deepEqual(c.availability, { 1: { from: '07:00', to: '15:00' }, 7: { off: true } })
assert.deepEqual([c.employment, c.min_week_hours, c.max_week_hours, c.max_days, c.preferred_shift], ['part_time', 12, 24, 3, 'closer'])
assert.equal(isEmptyCard(readCard(null)), true)
assert.equal(isEmptyCard(readCard({ availability: {}, notes: '   ', also_positions: [] })), true)
assert.equal(isEmptyCard(c), false)
assert.equal(readCard({ preferred_shift: 'graveyard', employment: 'temp' }).preferred_shift, null)

// Weekdays: 2026-12-14 is a Monday, 2026-12-20 a Sunday.
assert.equal(weekdayOf('2026-12-14'), '1')
assert.equal(weekdayOf('2026-12-20'), '7')

// The Schedule grid's warning.
assert.equal(availabilityProblem(c, '2026-12-20', '11:00:00', '18:00:00'), 'Not available Sundays (employee card)')
assert.equal(availabilityProblem(c, '2026-12-14', '07:00:00', '15:00:00'), null)
assert.equal(availabilityProblem(c, '2026-12-14', '07:00', '16:00'), 'Available 7a to 3p Mondays (employee card)')
assert.equal(availabilityProblem(c, '2026-12-14', '06:30', '12:00'), 'Available 7a to 3p Mondays (employee card)')
assert.equal(availabilityProblem(c, '2026-12-15', '05:00', '23:00'), null) // Tuesday: any time
assert.equal(availabilityProblem(null, '2026-12-20', '07:00', '15:00'), null)
assert.equal(availabilityProblem(c, '2026-12-14', '13:00', '01:00'), 'Available 7a to 3p Mondays (employee card)') // runs past midnight

// Labels.
assert.equal(compactTime('07:00'), '7a')
assert.equal(compactTime('15:30'), '3:30p')
assert.equal(compactTime('12:00'), '12p')
assert.equal(compactTime('00:30'), '12:30a')
assert.equal(windowLabel(undefined), 'Any time')
assert.equal(windowLabel({ off: true }), 'Not available')
assert.equal(windowHours({ from: '16:00', to: '19:00' }), 3)
assert.deepEqual(cardChips(c), ['Part-time', '12 to 24 h a week', 'Up to 3 days a week', 'Prefers closer', 'Can close', "Doesn't open", 'Also MSA'])
assert.deepEqual(cardChips(readCard({ max_week_hours: 30, can_open: true, can_close: true })), ['Up to 30 h a week', 'Can open and close'])
assert.deepEqual(cardChips(readCard({ min_week_hours: 20, can_open: false, can_close: false })), ['At least 20 h a week', "Doesn't open or close"])
assert.equal(availabilitySummary(c.availability), 'Off Sun · Limited hours Mon')
assert.equal(availabilitySummary({}), null)

console.log('all checks passed')
