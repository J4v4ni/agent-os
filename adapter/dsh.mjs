/**
 * Adapter to dsh internals. This is the only module allowed to depend on
 * dsh Cordis context APIs. Manager and Staff code calls through this adapter
 * instead of reaching into dsh directly.
 */

export function createDshAdapter(ctx) {
  const on = (event, handler) => {
    if (typeof ctx.on !== 'function') return () => {}
    return ctx.on(event, handler)
  }

  const inject = (deps, handler) => {
    if (typeof ctx.inject !== 'function') return () => {}
    return ctx.inject(deps, handler)
  }

  const effect = (cleanup, name) => {
    if (typeof ctx.effect !== 'function') return () => {}
    return ctx.effect(cleanup, name)
  }

  const get = (key) => {
    if (typeof ctx.get !== 'function') return undefined
    return ctx.get(key)
  }

  const logger = (name) => {
    if (typeof ctx.logger === 'function') return ctx.logger(name)
    return console
  }

  return {
    on,
    inject,
    effect,
    get,
    logger,
    ctx,
  }
}
