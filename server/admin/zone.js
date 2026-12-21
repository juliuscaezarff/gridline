// An IANA timezone name from the browser, checked against this server's
// timezone data, or null. Panels receive it as ctx.timeZone.
export function validZone(value) {
  if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return null
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return null
  }
}
