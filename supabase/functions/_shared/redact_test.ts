import { assert, assertEquals } from 'jsr:@std/assert@1'
import { looksLikeCardOrSsn, redactSensitive } from './redact.ts'

Deno.test('card numbers go, in any grouping; other long numbers stay', () => {
  assertEquals(redactSensitive('Charged to 4242 4242 4242 4242 today'), 'Charged to [card number removed] today')
  assertEquals(redactSensitive('Card 4111-1111-1111-1111.'), 'Card [card number removed].')
  assertEquals(redactSensitive('Amex 378282246310005'), 'Amex [card number removed]')
  // Not a card: fails the checksum, or too short.
  assertEquals(redactSensitive('Order 1234567890123456 shipped'), 'Order 1234567890123456 shipped')
  assertEquals(redactSensitive('Call (940) 867-6366'), 'Call (940) 867-6366')
  // What IT needs is kept.
  assertEquals(redactSensitive('Visa ending in 4242, account SPT-88412, invoice 2291'), 'Visa ending in 4242, account SPT-88412, invoice 2291')
})

Deno.test('SSNs, bank numbers, passwords and codes go', () => {
  assert(!redactSensitive('SSN: 123-45-6789').includes('6789'))
  assert(!redactSensitive('Social security number 123456789').includes('123456789'))
  assert(!redactSensitive('Employee 123-45-6789').includes('6789'))
  assert(!redactSensitive('Routing number: 111000025 Account number 9876543210').includes('111000025'))
  assertEquals(redactSensitive('Bank account #: 000123456789'), 'Bank account #: [removed]')
  assertEquals(redactSensitive('Your temporary password is Xk9#pq2!'), 'Your temporary password is [removed]')
  assertEquals(redactSensitive('Verification code: 448120'), 'Verification code: [removed]')
  assertEquals(redactSensitive('PIN = 4821'), 'PIN = [removed]')
})

Deno.test('a field that is only a card number or SSN is dropped', () => {
  assert(looksLikeCardOrSsn('4242 4242 4242 4242'))
  assert(looksLikeCardOrSsn('123-45-6789'))
  assert(!looksLikeCardOrSsn('8352 10 042 0193771'))
  assert(!looksLikeCardOrSsn('SPT-88412'))
  assert(!looksLikeCardOrSsn('AC4f0c1d'))
})
