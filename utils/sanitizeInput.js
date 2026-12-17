export function sanitizeId(str = "") {
  return typeof str === "string" ? str.replace(/[^a-zA-Z0-9]/g, "") : ""
}
export function sanitizeRef(str = "") {
  return typeof str === "string" ? str.replace(/[^A-Za-z0-9_]/g, "") : ""
}
// Wrapped card and trader type keys are camelCase enum values in gmx-interface
export function sanitizeWrappedKey(str = "") {
  return typeof str === "string" && /^[A-Za-z]{1,32}$/.test(str) ? str : ""
}
// ECO-70: a Wrapped story has at most 5 guesses
const MAX_WRAPPED_GUESSES = 5

// "3-5" = 3 of 5 guesses right
export function sanitizeScore(str = "") {
  const match =
    typeof str === "string" ? str.match(/^(\d{1,2})-(\d{1,2})$/) : null
  if (!match) return ""
  const known = Number(match[1])
  const total = Number(match[2])
  return total > 0 && total <= MAX_WRAPPED_GUESSES && known <= total
    ? `${known}-${total}`
    : ""
}
