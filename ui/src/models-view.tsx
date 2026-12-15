import { useMemo, useState } from 'react'
import {
  isProviderConnected,
  preferFreeRoute,
  providerRef,
  resolveModelForProvider,
  resolveRoute,
  workbench,
} from './workbench'
import type { ModelCategory, PublicModel, PublicModelProvider, WorkbenchState } from './workbench'

const CATEGORIES: { id: ModelCategory; label: string }[] = [
  { id: 'coding', label: 'Coding' },
  { id: 'writing', label: 'Writing' },
  { id: 'assistant', label: 'Assistant' },
]

type ModelSort = 'default' | 'providers' | 'name' | 'cost' | 'context'

/** One provider's answer for one model, plus the route the page can run. */
interface Offer {
  provider: PublicModelProvider
  connected: boolean
}

function priceText(offer: PublicModelProvider): string {
  if (offer.isFree) return 'no charge'
  const fmt = (n: number): string => (n === 0 ? '0' : n < 0.01 ? n.toFixed(4) : n.toFixed(2))
  // A negative price in the catalog means variable pricing, not free.
  const input = typeof offer.inputCost === 'number' && offer.inputCost >= 0 ? offer.inputCost : undefined
  const output = typeof offer.outputCost === 'number' && offer.outputCost >= 0 ? offer.outputCost : undefined
  if (input === undefined && output === undefined) return 'price not listed'
  return `$${fmt(input ?? 0)} in / $${fmt(output ?? 0)} out per 1M`
}

/** True when the last call on this route ran out of credits or tokens. */
function routeOutFor(provider: string, state: Pick<WorkbenchState, 'exhaustedRoutes'>): boolean {
  const key = provider.toLowerCase()
  return state.exhaustedRoutes.some((route) => route.toLowerCase().startsWith(`${key}|`))
}

function routeOut(offer: PublicModelProvider, state: Pick<WorkbenchState, 'exhaustedRoutes'>): boolean {
  return routeOutFor(offer.id, state)
}

/** The name the settings page shows for a route, or the route id. */
function providerNameFor(route: string, state: WorkbenchState): string {
  const wanted = route.toLowerCase()
  for (const p of state.settings?.providers ?? []) {
    if (resolveRoute(p.id, state).toLowerCase() === wanted) return p.name
  }
  return route
}

/**
 * A free route only counts when the provider's own model list has that exact
 * `:free` id. Without this check the badge can point a run at an id the
 * Harness refuses, or fall back to the paid model that needs credits.
 */
function usableOffer(offer: PublicModelProvider, state: WorkbenchState): PublicModelProvider {
  if (!offer.isFree) return offer
  const provider = resolveRoute(offer.id, state)
  const group = (state.catalog?.groups ?? []).find((g) => g.id.toLowerCase() === provider.toLowerCase())
  if (group === undefined) return offer
  const id = offer.modelId
  if (id === undefined || group.models.some((m) => m.id === id)) return offer
  return {
    ...offer,
    isFree: false,
    modelId: offer.paidModelId ?? id.replace(/:free$/i, ''),
    inputCost: offer.paidInputCost,
    outputCost: offer.paidOutputCost,
  }
}

function offersFor(model: PublicModel, state: WorkbenchState): Offer[] {
  const rows = model.providers.map((provider) => ({
    provider: usableOffer(provider, state),
    connected: isProviderConnected(provider.id, state),
  }))
  // Free routes first, connected before unconnected, paid last. The first row
  // is what a click picks, so the free provider leads the list.
  const rank = (row: Offer): number => (row.provider.isFree ? 0 : 2) + (row.connected ? 0 : 1)
  return rows.sort((a, b) => rank(a) - rank(b))
}

/**
 * The route a click will run. A free route on a connected provider always
 * wins. A free route with no key cannot run, so a connected provider comes
 * next and the card offers the free one as a connection instead.
 */
function chosenOffer(
  model: PublicModel,
  state: WorkbenchState,
): { offer: PublicModelProvider | undefined; freeMine: PublicModelProvider[]; freeElsewhere: PublicModelProvider[] } {
  const all = offersFor(model, state)
  const connected = all.filter((row) => row.connected).map((row) => row.provider)
  const freeMine = connected.filter((offer) => offer.isFree)
  const freeElsewhere = all.filter((row) => !row.connected && row.provider.isFree).map((row) => row.provider)
  const chosen =
    freeMine[0] ??
    connected.find((offer) => !routeOut(offer, state)) ??
    connected[0] ??
    freeElsewhere[0] ??
    model.providers[0]
  return { offer: chosen, freeMine, freeElsewhere }
}

function isFreeOnMyProviders(model: PublicModel, state: WorkbenchState): boolean {
  return chosenOffer(model, state).freeMine.length > 0
}

function minInputCost(model: PublicModel, state: WorkbenchState): number {
  const { offer } = chosenOffer(model, state)
  if (offer === undefined) return Number.POSITIVE_INFINITY
  if (offer.isFree) return 0
  if (typeof offer.inputCost === 'number' && offer.inputCost >= 0) return offer.inputCost
  let min = Number.POSITIVE_INFINITY
  for (const p of model.providers) {
    if (typeof p.inputCost === 'number' && p.inputCost < min) min = p.inputCost
  }
  return min
}

function maxContext(model: PublicModel): number {
  let max = 0
  for (const p of model.providers) {
    if (typeof p.contextLimit === 'number' && p.contextLimit > max) max = p.contextLimit
  }
  return max
}

function pickRoutingTarget(
  offer: PublicModelProvider | undefined,
  model: PublicModel,
  state: WorkbenchState,
): { provider: string; model: string } | undefined {
  if (offer === undefined) return undefined
  return resolveModelForProvider(offer.id, offer.modelId ?? model.id, state)
}

function isAssignedTarget(
  assigned: { provider: string; model: string } | undefined,
  target: { provider: string; model: string } | undefined,
  publicId: string,
): boolean {
  if (assigned === undefined || target === undefined) return false
  if (assigned.provider.toLowerCase() !== target.provider.toLowerCase()) return false
  const shortId = publicId.includes('/') ? publicId.slice(publicId.indexOf('/') + 1) : publicId
  return assigned.model === target.model || assigned.model === publicId || assigned.model === shortId
}

export function ModelsView({ state }: { state: WorkbenchState }) {
  const [query, setQuery] = useState('')
  const [selectedCats, setSelectedCats] = useState<ModelCategory[]>([])
  const [freeMine, setFreeMine] = useState(false)
  const [freeAnywhere, setFreeAnywhere] = useState(false)
  /** Minimum number of connected free providers to pool (0 = any). */
  const [poolMin, setPoolMin] = useState(0)
  const [selectedProvider, setSelectedProvider] = useState('all')
  const [sortBy, setSortBy] = useState<ModelSort>('default')
  const [connecting, setConnecting] = useState<PublicModelProvider | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const toggleCat = (cat: ModelCategory): void => {
    setSelectedCats((prev) => (prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]))
  }

  const models = state.publicModels
  const providerOptions = useMemo(() => {
    const auth = { providers: state.providers, credentials: state.credentials }
    const byId = new Map<string, { id: string; name: string; connected: boolean }>()
    for (const m of models ?? []) {
      for (const p of m.providers) {
        const key = p.id.toLowerCase()
        if (!byId.has(key)) {
          byId.set(key, { id: key, name: p.name, connected: isProviderConnected(p.id, auth) })
        }
      }
    }
    return [...byId.values()].sort((a, b) => {
      if (a.connected !== b.connected) return a.connected ? -1 : 1
      return a.name.localeCompare(b.name)
    })
  }, [models, state.providers, state.credentials])

  const freeMineCount = useMemo(
    () => (models ?? []).filter((m) => isFreeOnMyProviders(m, state)).length,
    [models, state],
  )

  /** Pool sizes that really exist, so the filter only offers real choices. */
  const poolOptions = useMemo(() => {
    const sizes = new Set<number>()
    for (const m of models ?? []) {
      const size = chosenOffer(m, state).freeMine.length
      if (size >= 2) sizes.add(size)
    }
    return [...sizes].sort((a, b) => a - b)
  }, [models, state])


  const filtered = useMemo(() => {
    const list = models ?? []
    const q = query.trim().toLowerCase()
    const matches = list.filter((m) => {
      if (freeMine && !isFreeOnMyProviders(m, state)) return false
      if (freeAnywhere && !m.hasFree) return false
      if (poolMin >= 2 && chosenOffer(m, state).freeMine.length < poolMin) return false
      if (selectedProvider !== 'all' && !m.providers.some((p) => p.id.toLowerCase() === selectedProvider)) return false
      if (selectedCats.length > 0 && !selectedCats.every((c) => m.categories.includes(c))) return false
      if (q.length > 0) {
        const hay = `${m.id} ${m.name} ${m.providers.map((p) => p.name).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    if (sortBy === 'default') return matches
    return [...matches].sort((a, b) => {
      if (sortBy === 'providers') {
        const diff = b.providers.length - a.providers.length
        return diff !== 0 ? diff : a.name.localeCompare(b.name)
      }
      if (sortBy === 'name') return a.name.localeCompare(b.name)
      if (sortBy === 'cost') {
        const diff = minInputCost(a, state) - minInputCost(b, state)
        return diff !== 0 ? diff : a.name.localeCompare(b.name)
      }
      const ctxDiff = maxContext(b) - maxContext(a)
      return ctxDiff !== 0 ? ctxDiff : a.name.localeCompare(b.name)
    })
  }, [models, state, freeMine, freeAnywhere, poolMin, selectedProvider, selectedCats, query, sortBy])

  /** Free providers on the models in view that still have no key. */
  const missingFreeProviders = useMemo(() => {
    const names = new Set<string>()
    for (const m of filtered) {
      for (const row of offersFor(m, state)) {
        if (!row.connected && row.provider.isFree) names.add(row.provider.name)
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [filtered, state])

  const submitConnect = async (): Promise<void> => {
    if (connecting === null || apiKey.trim().length === 0) return
    await workbench.connectModelProvider(connecting, apiKey)
    setApiKey('')
    setConnecting(null)
  }

  return (
    <div className="models-view">
      <div className="models-toolbar">
        <input
          className="panel-search models-search"
          type="search"
          placeholder="Search all models or providers…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="models-filters" role="group" aria-label="Model filters">
          {CATEGORIES.map((cat) => {
            const active = selectedCats.includes(cat.id)
            return (
              <button
                key={cat.id}
                className={`chip${active ? ' on' : ''}`}
                aria-pressed={active}
                onClick={() => toggleCat(cat.id)}
              >
                {cat.label}
              </button>
            )
          })}
          <button
            className={`chip${freeMine ? ' on' : ''}`}
            aria-pressed={freeMine}
            title="Models that run at no charge on a provider you have connected"
            onClick={() => setFreeMine((v) => !v)}
          >
            Free on my providers
          </button>
          <button
            className={`chip${freeAnywhere ? ' on' : ''}`}
            aria-pressed={freeAnywhere}
            title="Models with a no-charge route on any provider, connected or not"
            onClick={() => setFreeAnywhere((v) => !v)}
          >
            Free anywhere
          </button>
          {poolOptions.length > 0 && (
            <select
              className="panel-input model-filter-select"
              aria-label="Filter by free pool size"
              title="Models that run free on this many connected providers at once"
              value={poolMin}
              onChange={(e) => setPoolMin(Number(e.target.value))}
            >
              <option value={0}>Free pool: any</option>
              {poolOptions.map((size) => (
                <option key={size} value={size}>
                  {size}x or more free
                </option>
              ))}
            </select>
          )}
          <select
            className="panel-input model-filter-select"
            aria-label="Filter by provider"
            value={selectedProvider}
            onChange={(e) => setSelectedProvider(e.target.value)}
          >
            <option value="all">All providers</option>
            {providerOptions.map((prov) => (
              <option key={prov.id} value={prov.id}>
                {prov.connected ? `✓ ${prov.name}` : prov.name}
              </option>
            ))}
          </select>
          <select
            className="panel-input model-filter-select"
            aria-label="Sort models"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ModelSort)}
          >
            <option value="default">Sort: Default</option>
            <option value="providers">Sort: Most providers</option>
            <option value="name">Sort: Name (A–Z)</option>
            <option value="cost">Sort: Lowest cost</option>
            <option value="context">Sort: Largest context</option>
          </select>
        </div>
        <span className="side-note">
          {filtered.length} / {(models ?? []).length} models · {freeMineCount} free on your providers (
          {state.publicModelsSource ?? 'loading'})
        </span>
      </div>

      {(freeMine || freeAnywhere) && missingFreeProviders.length > 0 && (
        <p className="free-missing">
          Free here, no key yet: {missingFreeProviders.join(', ')}
        </p>
      )}

      {state.panelLoading && (models ?? []).length === 0 ? (
        <p className="side-note">Loading public model catalog…</p>
      ) : filtered.length === 0 ? (
        <p className="side-note">No models match the active filters.</p>
      ) : (
        <div className="model-grid">
          {filtered.slice(0, 150).map((model) => {
            const { offer, freeMine: freeConnected, freeElsewhere } = chosenOffer(model, state)
            const offers = offersFor(model, state)
            const baseTarget = pickRoutingTarget(offer, model, state)
            // The catalog can list the same model free on a connected provider
            // under another id (a `:free` twin). Look past this card's own
            // provider list before asking the user for another key.
            const freeRoute = baseTarget === undefined ? undefined : preferFreeRoute(baseTarget, state)
            const movedToFree =
              baseTarget !== undefined &&
              freeRoute !== undefined &&
              freeRoute.provider.toLowerCase() !== baseTarget.provider.toLowerCase()
            const target = freeRoute ?? baseTarget
            const freeLabel =
              movedToFree && freeRoute !== undefined ? providerNameFor(freeRoute.provider, state) : undefined
            const isManager = isAssignedTarget(state.managerModel, target, model.id)
            const isStaff = isAssignedTarget(state.staffModel, target, model.id)
            const menuOpen = openMenuId === model.id
            const out = target !== undefined && routeOutFor(target.provider, state)
            const needsKey = target !== undefined && !isProviderConnected(target.provider, state)
            // A free provider with no key is still worth offering next to the
            // connected route the model can run on now.
            const connectOffer = needsKey ? offer : freeElsewhere[0]
            return (
              <article key={model.id} className="model-card">
                <div className="model-card-head">
                  <strong className="model-name">{model.name}</strong>
                  <div
                    className="model-head-actions"
                    onMouseLeave={() => {
                      if (menuOpen) setOpenMenuId(null)
                    }}
                  >
                    {freeConnected.length > 1 && (
                      <span
                        className="badge ok"
                        title={`${freeConnected.length} connected free providers will be pooled across a session`}
                      >
                        {freeConnected.length}x pool
                      </span>
                    )}
                    {freeConnected.length > 0 ? (
                      <span
                        className="badge ok"
                        title={`${freeConnected[0].name} runs ${freeConnected[0].modelId ?? model.id} at no charge`}
                      >
                        free on {freeConnected[0].name}
                      </span>
                    ) : freeLabel !== undefined ? (
                      <span
                        className="badge ok"
                        title={`${freeLabel} runs ${target?.model ?? model.id} at no charge`}
                      >
                        free on {freeLabel}
                      </span>
                    ) : freeElsewhere.length > 0 ? (
                      <span
                        className="badge hint"
                        title={`${freeElsewhere.map((p) => p.name).join(', ')} ${freeElsewhere.length === 1 ? 'runs' : 'run'} this at no charge. Click the orange provider below to add a key.`}
                      >
                        free on{' '}
                        {freeElsewhere.length === 1
                          ? freeElsewhere[0].name
                          : `${freeElsewhere[0].name} +${freeElsewhere.length - 1}`}{' '}
                        · not connected
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="chip model-menu-btn"
                      aria-label={`Model actions for ${model.name}`}
                      aria-expanded={menuOpen}
                      onClick={() => setOpenMenuId(menuOpen ? null : model.id)}
                    >
                      ⋯
                    </button>
                    {menuOpen && (
                      <div className="rowmenu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          className={isManager ? 'on' : undefined}
                          disabled={target === undefined || out || needsKey}
                          title={needsKey ? `Connect ${offer?.name} first` : undefined}
                          onClick={() => {
                            if (target !== undefined) workbench.setManagerModel(target.provider, target.model)
                            setOpenMenuId(null)
                          }}
                        >
                          {isManager ? '✓ ' : ''}Set as Manager Model
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={isStaff ? 'on' : undefined}
                          disabled={target === undefined || out || needsKey}
                          title={needsKey ? `Connect ${offer?.name} first` : undefined}
                          onClick={() => {
                            if (target !== undefined) workbench.setStaffModel(target.provider, target.model)
                            setOpenMenuId(null)
                          }}
                        >
                          {isStaff ? '✓ ' : ''}Set as Staff Model
                        </button>
                        {connectOffer !== undefined && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setConnecting(connectOffer)
                              setApiKey('')
                              setOpenMenuId(null)
                            }}
                          >
                            Connect {connectOffer.name} to run it{connectOffer.isFree ? ' free' : ''}…
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="model-id">{model.id}</div>
                <div className="model-cats">
                  {model.categories.map((cat) => (
                    <span key={cat} className="cat-tag">
                      {cat}
                    </span>
                  ))}
                </div>
                {offer === undefined ? (
                  <div className="model-route muted">No provider listed.</div>
                ) : (
                  <div className={`model-route${out ? ' bad' : ''}`}>
                    {out ? 'Out of credits on ' : 'Runs on '}
                    <strong>{freeLabel ?? offer.name}</strong>
                    {movedToFree ? ' · no charge' : <> · {priceText(offer)}</>}
                    {!movedToFree && offer.modelId !== undefined && offer.modelId !== model.id && (
                      <span className="model-route-id"> {offer.modelId}</span>
                    )}
                    {!isProviderConnected(offer.id, state) && !movedToFree && ' · no key yet'}
                  </div>
                )}
                <div className="model-providers">
                  {offers.map(({ provider: prov, connected }) => {
                    const tier = prov.freeTier
                    const hint = tier === undefined ? undefined : `${prov.name}: ${tier.label}`
                    if (connected) {
                      return (
                        <span
                          key={prov.id}
                          className="provider-pill connected"
                          title={hint ?? `${prov.name}, connected`}
                        >
                          ✓ {prov.name}
                          {prov.isFree ? ' · free' : ''}
                        </span>
                      )
                    }
                    return (
                      <button
                        key={prov.id}
                        className={`provider-pill unconnected${prov.isFree ? ' free' : ''}`}
                        title={hint ?? `Connect ${prov.name}`}
                        onClick={() => {
                          setConnecting(prov)
                          setApiKey('')
                        }}
                      >
                        + {prov.name}
                        {prov.isFree ? ' · free' : ''}
                      </button>
                    )
                  })}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {connecting !== null && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Connect ${connecting.name}`}>
          <div className="modal-card">
            <h3>Connect {connecting.name}</h3>
            {connecting.freeTier !== undefined && (
              <p className="side-note">
                {connecting.freeTier.label}
                {connecting.freeTier.source !== undefined && (
                  <>
                    {' '}
                    <a href={connecting.freeTier.source} target="_blank" rel="noreferrer">
                      Details
                    </a>
                  </>
                )}
              </p>
            )}
            <p className="side-note">
              Stores credential ref <code>{providerRef(resolveRoute(connecting.id, state), state)}</code> via{' '}
              <code>credentials/set</code>. Keys are never logged or read back.
              {connecting.baseUrl !== undefined && !isProviderConnected(connecting.id, state) &&
                ` The Harness has no route for this provider yet, so the route is added to Settings first.`}
            </p>
            <input
              className="panel-search secret-input"
              type="text"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              autoFocus
              placeholder={`Paste ${connecting.name} API key…`}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitConnect()
                if (e.key === 'Escape') setConnecting(null)
              }}
            />
            <div className="modal-actions">
              <button className="chip" onClick={() => setConnecting(null)}>
                Cancel
              </button>
              <button
                className="approve"
                disabled={apiKey.trim().length === 0 || state.busy === 'provider'}
                onClick={() => void submitConnect()}
              >
                {state.busy === 'provider' ? 'Saving…' : 'Connect provider'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
