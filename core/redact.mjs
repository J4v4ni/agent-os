/**
 * Secret and personal-data redaction for all Agent OS logs.
 * Ensures API keys, bearer tokens, and credential-like strings never reach disk logs.
 */

const SECRET_PATTERNS = [
  // OpenAI / DeepSeek / Anthropic / OpenRouter / Groq style keys
  /\b(sk-[A-Za-z0-9_-]{12,})\b/g,
  /\b(gsk_[A-Za-z0-9_-]{12,})\b/g,
  /\b(AIza[A-Za-z0-9_-]{20,})\b/g,
  /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  // Bearer tokens
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
  // Key=value / JSON secret fields
  /((?:api[_-]?key|secret|token|password|authorization)\s*[:=]\s*["']?)[^\s"',;}]{8,}/gi,
  // Launch/sign-in tokens in a URL, e.g. /auth?token=abc
  /([?&](?:token|access_token)=)[A-Za-z0-9._~+/=-]{6,}/gi,
]

/** Redact secret-looking substrings from a string. */
export function redactString(input) {
  if (typeof input !== 'string') return input
  let out = input
  out = out.replace(SECRET_PATTERNS[0], '[REDACTED_KEY]')
  out = out.replace(SECRET_PATTERNS[1], '[REDACTED_KEY]')
  out = out.replace(SECRET_PATTERNS[2], '[REDACTED_KEY]')
  out = out.replace(SECRET_PATTERNS[3], '[REDACTED_KEY]')
  out = out.replace(SECRET_PATTERNS[4], '$1[REDACTED_TOKEN]')
  out = out.replace(SECRET_PATTERNS[5], '$1[REDACTED]')
  out = out.replace(SECRET_PATTERNS[6], '$1[REDACTED_TOKEN]')
  return out
}

/** Recursively redact strings inside objects/arrays for structured logging. */
export function redactValue(value) {
  if (typeof value === 'string') return redactString(value)
  if (Array.isArray(value)) return value.map(redactValue)
  if (value !== null && typeof value === 'object') {
    const copy = {}
    for (const [k, v] of Object.entries(value)) {
      if (/^(apiKey|secret|password|token|authorization)$/i.test(k) && typeof v === 'string') {
        copy[k] = '[REDACTED]'
      } else {
        copy[k] = redactValue(v)
      }
    }
    return copy
  }
  return value
}
