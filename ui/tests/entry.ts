// The test entry: every check runs in one bundled Node script.
//
// The bundle is built with rolldown (the bundler Vite already ships), so the
// store is exercised as the browser would run it, with a fake Host instead of
// a gateway.

import './stubs.ts'
import { run } from './harness.ts'
import './routing.test.ts'
import './model.test.ts'
import './provider.test.ts'
import './events.test.ts'

await run()
