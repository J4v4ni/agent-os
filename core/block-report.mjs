/**
 * Block report: turns a blocked or failed tool call into a short answer to
 * three questions — what stopped the call, why it stopped, and how to unblock
 * it. The running harness prints this at once, so a refusal is never a silent
 * stall. The same text goes to the model, so it can tell the user.
 *
 * Rules are tried in order; the first match wins. Every rule is a pure
 * function of the tool name, the error code and the error text.
 */

/** @typedef {{ id: string, title: string, why: string, fix: string }} BlockReport */

/** One rule: match a call, then report the block. */
const RULES = [
  {
    id: 'plan-mode',
    test: ({ code, message }) => /PLAN_MODE_TOOL_BLOCKED/i.test(code) || /plan mode is on/i.test(message),
    title: 'Plan mode blocked this tool',
    why: 'Plan mode is on. This session runs the Manager, which may only read and research.',
    fix: 'Run /plan off, or switch the session to Build mode (Staff), then send the request again.',
  },
  {
    id: 'sandbox-write',
    test: ({ code, message }) =>
      /windows-acl|SetNamedSecurityInfoW|sandbox-local/i.test(`${code} ${message}`),
    title: 'The sandbox could not write to the workspace folder',
    why: 'The Windows sandbox needs write access to the folder and did not get it (Win32 5, access denied).',
    fix: 'Run /permission danger-full-access in this session, then send the request again. '
      + 'To keep the sandbox, give your Windows user the Modify right on the project folder.',
  },
  {
    id: 'approval',
    test: ({ code, message }) => /approval/i.test(code) || /\bnot approved\b|approval (?:service|required|denied)/i.test(message),
    title: 'The call waited for approval and did not get it',
    why: 'This call needs your approval before it can run, and no answer arrived.',
    fix: 'Approve the request in the Workbench, or run /permission danger-full-access to run without approval prompts.',
  },
  {
    id: 'no-answering-service',
    test: ({ code, message }) =>
      /NO_PROVIDER/i.test(code) || /no user-questions answerer|no provider (?:for|accepted)/i.test(message),
    title: 'No component in this build answers the question',
    why: 'The tool asked the harness for an answer, and no answerer is loaded in this build.',
    fix: 'Run /plan off to leave Plan mode, then send the request again.',
  },
  {
    id: 'no-credits',
    test: ({ code, message }) =>
      /openrouter_credits|insufficient_quota|payment_required/i.test(code)
      || /requires more credits|openrouter_credits|\b402\b/i.test(message),
    title: 'The model provider has no credits left',
    why: 'The provider refused the request, because the account balance does not cover it.',
    fix: 'Add credits at openrouter.ai/settings/credits, or pick a free model in Settings → Routing.',
  },
  {
    id: 'no-credential',
    test: ({ code, message }) => /MISSING_CREDENTIAL/i.test(code) || /missing (?:api )?(?:key|credential)/i.test(message),
    title: 'The provider key is missing',
    why: 'No key is stored for the provider this route uses.',
    fix: 'Add the provider key in Settings → Providers.',
  },
  {
    id: 'fs-denied',
    test: ({ code, message }) => /EACCES|EPERM|ACCESS_DENIED/i.test(`${code} ${message}`) || /access is denied/i.test(message),
    title: 'Windows refused access to the file or folder',
    why: 'Your Windows user has no write access to this path, or another program holds the file.',
    fix: 'Close the program that holds the file, or give your Windows user the Modify right on the folder.',
  },
  {
    id: 'timeout',
    test: ({ code, message }) => /ETIMEDOUT|TIMEOUT/i.test(code) || /\btimed out\b|\btimeout\b/i.test(message),
    title: 'The call ran out of time',
    why: 'The command or tool hit its time limit and was stopped before it finished.',
    fix: 'Raise the time limit, or run the work in smaller parts.',
  },
  {
    id: 'command-missing',
    test: ({ code, message }) =>
      /ENOENT|COMMAND_NOT_FOUND/i.test(`${code} ${message}`)
      || /command not found|is not recognized as/i.test(message),
    title: 'The command or file was not found',
    why: 'The program is not on PATH, or the path does not exist.',
    fix: 'Install the program, or give its full path in the command.',
  },
]

/**
 * Classify a blocked or failed tool call.
 *
 * @param {{ tool?: string, message?: string, code?: string }} input - the tool
 *   name, the error text and the error code, as the harness reports them.
 * @returns {BlockReport | null} the report, or null when the call is not a
 *   known block.
 */
export function classifyBlock({ tool, message = '', code = '' } = {}) {
  const text = typeof message === 'string' ? message : ''
  const info = typeof code === 'string' ? code : ''
  for (const rule of RULES) {
    if (!rule.test({ tool, code: info, message: text })) continue
    return { id: rule.id, title: rule.title, why: rule.why, fix: rule.fix }
  }
  return null
}

/**
 * Render a report as the one line the harness prints and logs.
 * @param {BlockReport} report
 * @returns {string}
 */
export function formatBlockLine(report) {
  return `BLOCKED (${report.id}): ${report.title}. Why: ${report.why} Fix: ${report.fix}`
}

/**
 * Render a report as the note added to the model-facing tool result, so the
 * agent tells the user the same thing.
 * @param {BlockReport} report
 * @returns {string}
 */
export function formatBlockNote(report) {
  return `\n\n[agent-os] ${formatBlockLine(report)}`
}
