// A tiny test runner: no framework is installed, and the Workbench store is
// plain TypeScript, so a bundled Node script with a dozen assertions is enough
// to keep the store honest.

type TestFn = () => void | Promise<void>

interface TestCase {
  suite: string
  name: string
  run: TestFn
}

const cases: TestCase[] = []
let currentSuite = 'tests'

/** Group the checks that follow under one name. */
export function suite(name: string): void {
  currentSuite = name
}

/** Register one check. */
export function test(name: string, run: TestFn): void {
  cases.push({ suite: currentSuite, name, run })
}

/** Fail loudly unless the value is true. */
export function ok(value: unknown, message: string): void {
  if (value !== true) throw new Error(`expected true: ${message}`)
}

/** Fail unless the two values are the same, after a JSON comparison. */
export function equal(actual: unknown, expected: unknown, message: string): void {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${message}\n  actual:   ${a}\n  expected: ${b}`)
}

/** Fail unless the text contains the fragment. */
export function includes(text: string, fragment: string, message: string): void {
  if (!text.includes(fragment)) throw new Error(`${message}\n  text: ${text}\n  wanted: ${fragment}`)
}

/** Run every registered check and report. The process exits non-zero on failure. */
export async function run(): Promise<void> {
  let failed = 0
  let suiteName = ''
  for (const item of cases) {
    if (item.suite !== suiteName) {
      suiteName = item.suite
      console.log(`\n${suiteName}`)
    }
    try {
      await item.run()
      console.log(`  PASS  ${item.name}`)
    } catch (error) {
      failed += 1
      const message = error instanceof Error ? error.message : String(error)
      console.log(`  FAIL  ${item.name}\n        ${message.replace(/\n/g, '\n        ')}`)
    }
  }
  console.log(`\n${cases.length - failed}/${cases.length} checks passed`)
  if (failed > 0) process.exitCode = 1
}
