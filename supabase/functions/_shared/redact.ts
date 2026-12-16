// Takes sensitive personal numbers and secrets out of text before it goes to the AI or is
// saved, for IT > Subscriptions (subs-extract, subs-gmail-scan). Pure, tested in redact_test.ts.
//
// Removed: card numbers (13 to 19 digits that pass the card checksum), Social Security
// numbers, bank routing and account numbers, and passwords, PINs and one-time codes.
// A vendor's own account or invoice number is kept: it's what IT needs to find the account.

// The Luhn check every card number passes (and about 1 in 10 random numbers).
function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

export function redactSensitive(text: string): string {
  if (!text) return text
  return text
    // Card numbers, written together or in groups of digits.
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => {
      const d = m.replace(/\D/g, '')
      return d.length >= 13 && d.length <= 19 && luhn(d) ? '[card number removed]' : m
    })
    // Social Security numbers: the usual 123-45-6789, or nine digits after SSN.
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[SSN removed]')
    .replace(/\b(ssn|social security(?: number| no\.?)?)(\s*[:#]?\s*)\d{3}[- ]?\d{2}[- ]?\d{4}\b/gi, '$1$2[removed]')
    // Bank routing and account numbers, by their label.
    .replace(/\b(routing|aba|iban|bank account|checking account|savings account)((?:\s*(?:number|no\.?|#))?\s*[:#]?\s*)[A-Z0-9][A-Z0-9 -]{4,32}\d\b/gi, '$1$2[removed]')
    // Passwords, PINs and codes.
    .replace(/\b(temporary password|password|passcode|pin|one-time code|one time code|verification code|security code|access code)(\s*(?:is|:|=)\s*)\S+/gi, '$1$2[removed]')
}

// A whole field that is nothing but a card number (or an SSN) is dropped.
export function looksLikeCardOrSsn(value: string): boolean {
  const d = (value ?? '').replace(/[\s-]/g, '')
  if (/^\d{3}-?\d{2}-?\d{4}$/.test((value ?? '').trim()) && d.length === 9) return true
  return /^\d{13,19}$/.test(d) && luhn(d)
}
