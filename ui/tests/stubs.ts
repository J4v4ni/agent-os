// Browser stubs for the Node test run.
//
// The workbench store reads `window.localStorage` while its module is
// evaluated, so these globals must exist before `src/workbench.ts` is
// imported. Every test file imports this module first; ES module evaluation
// order guarantees it runs before the store.

const storage = new Map<string, string>()

;(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (key: string): string | null => storage.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      storage.set(key, String(value))
    },
    removeItem: (key: string): void => {
      storage.delete(key)
    },
    clear: (): void => {
      storage.clear()
    },
  },
  // Timers never fire: every test drives its own steps.
  setTimeout: (): number => 0,
  clearTimeout: (): void => {},
  setInterval: (): number => 0,
  clearInterval: (): void => {},
  location: { replace: (): void => {}, href: 'http://localhost/' },
  addEventListener: (): void => {},
  removeEventListener: (): void => {},
}

/** The stored values, so a test can check what the page remembered. */
export function localStorageValue(key: string): string | null {
  return storage.get(key) ?? null
}

/** Forget everything the page remembered between tests. */
export function clearLocalStorage(): void {
  storage.clear()
}
