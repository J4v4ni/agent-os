import { useState } from 'react'
import { PI_AI_PROTOCOLS, providerRef, routingProviderGroups, workbench } from './workbench'
import type { WorkbenchState } from './workbench'
import { Empty, Page } from './panels'

const svgProps = {
  viewBox: '0 0 24 24',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

type SettingsTab = 'providers' | 'routing' | 'projects' | 'profile'

function fullJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return ''
  }
}

export function SettingsPanel({ state }: { state: WorkbenchState }) {
  const settings = state.settings
  const [tab, setTab] = useState<SettingsTab>('providers')
  const [addingProvider, setAddingProvider] = useState(false)
  const [providerMode, setProviderMode] = useState<'third-party' | 'custom'>('third-party')

  // Third-party model provider state
  const [route, setRoute] = useState('')
  const [key, setKey] = useState('')
  const [keyReveal, setKeyReveal] = useState(false)
  const [tpBaseUrl, setTpBaseUrl] = useState('')
  const [tpRetry, setTpRetry] = useState('default')
  const [tpModels, setTpModels] = useState<string[]>([])
  const [tpModelDraft, setTpModelDraft] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<string>()

  // Custom model API state
  const [customId, setCustomId] = useState('')
  const [customName, setCustomName] = useState('')
  const [customBaseUrl, setCustomBaseUrl] = useState('')
  const [customProtocol, setCustomProtocol] = useState('openai-completions')
  const [customKey, setCustomKey] = useState('')
  const [customKeyReveal, setCustomKeyReveal] = useState(false)
  const [customModels, setCustomModels] = useState<string[]>([])
  const [customModelDraft, setCustomModelDraft] = useState('')

  const directory = state.providers ?? []
  const stored = route === '' ? undefined : state.credentials?.[providerRef(route, state)]
  const connected = directory.filter(
    (row) => state.credentials?.[providerRef(row.provider, state)]?.configured === true,
  )
  const busy = state.busy === 'provider'

  const stateText = (provider: string): string => {
    const info = state.credentials?.[providerRef(provider, state)]
    if (info?.configured === true) {
      if (info.source === 'environment') return 'key from environment'
      if (info.source === 'file') return 'key in the credentials file'
      return 'key stored'
    }
    return 'not configured'
  }

  return (
    <Page
      state={state}
      view="settings"
      title="Settings"
      subtitle="Providers, model routing, default projects folder, and profile configuration."
      endpoint="settings/describe"
    >
      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {(
          [
            ['providers', 'Providers'],
            ['routing', 'Model routing'],
            ['projects', 'Projects'],
            ['profile', 'Profile config'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`chip${tab === id ? ' on' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'providers' && (
        <>
          <div className="panel-tools">
            <button className={addingProvider ? 'approve on' : 'approve'} onClick={() => setAddingProvider(!addingProvider)}>
              + Add provider
            </button>
            <span className="panel-meta">{connected.length} connected</span>
          </div>

          {addingProvider && (
            <div className="panel-card">
              <div className="subtabs" role="tablist" aria-label="Provider type">
                <button
                  role="tab"
                  aria-selected={providerMode === 'third-party'}
                  className={`chip${providerMode === 'third-party' ? ' on' : ''}`}
                  onClick={() => setProviderMode('third-party')}
                >
                  Third-party model provider
                </button>
                <button
                  role="tab"
                  aria-selected={providerMode === 'custom'}
                  className={`chip${providerMode === 'custom' ? ' on' : ''}`}
                  onClick={() => setProviderMode('custom')}
                >
                  Custom model API
                </button>
              </div>

              {providerMode === 'third-party' ? (
                <>
                  <p className="side-note">
                    Pick OpenAI, Anthropic, DeepSeek, OpenRouter, Groq, or another built-in provider and enter its API key.
                  </p>
                  <label className="side-label" htmlFor="provider-route">
                    Provider
                  </label>
                  <select
                    id="provider-route"
                    className="panel-input"
                    value={route}
                    onChange={(event) => {
                      setRoute(event.target.value)
                      setKey('')
                    }}
                  >
                    <option value="">Choose a provider</option>
                    {directory.map((row) => (
                      <option key={row.provider} value={row.provider}>
                        {row.displayName} ({row.provider}) — {stateText(row.provider)}
                      </option>
                    ))}
                  </select>
                  <label className="side-label" htmlFor="provider-key">
                    API key
                  </label>
                  <div className="secret-row">
                    <input
                      id="provider-key"
                      className="panel-input secret-input"
                      type={keyReveal ? 'text' : 'password'}
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      value={key}
                      spellCheck={false}
                      disabled={route === ''}
                      placeholder={
                        route === ''
                          ? 'Choose a provider first'
                          : `Leave blank to use env (${providerRef(route, state)})`
                      }
                      onChange={(event) => setKey(event.target.value)}
                    />
                    <button
                      type="button"
                      className="iconbtn secret-toggle"
                      title={keyReveal ? 'Hide key' : 'Show key'}
                      aria-label={keyReveal ? 'Hide key' : 'Show key'}
                      onClick={() => setKeyReveal((prev) => !prev)}
                    >
                      <svg {...svgProps} style={{ width: 14, height: 14 }}>
                        {keyReveal ? (
                          <path d="M1 12s3-8 7-8 7 8 7 8-3 8-7 8-7-8-7-8m7-7C5.3 5 2 7.7 2 12c0 1.1.2 2.1.7 3 .1.2.2.5.4.7.1.1.2.3.3.4.3.3.7.5 1.1.5s.8-.2 1.1-.5c.1-.1.2-.2.3-.4.1-.2.3-.5.4-.7.5-.9.7-1.9.7-3 0-4.3-3.3-7-7-7" />
                        ) : (
                          <path d="M1 12s3-8 7-8 7 8 7 8-3 8-7 8-7-8-7-8m5.8-3.5c.6-.7 1-1.6 1-2.6 0-1.1-.9-2-2-2s-2 .9-2 2 .4 1.9 1 2.6zM12 8c0-1.1-.9-2-2-2s-2 .9-2 2 .4 1.9 1 2.6 1 .8 1 1.3 0 .3-.1.5-.2.5zM1 12c0-1.1.9-2 2-2s2 .9 2 2-.9 2-2 2-2-.9-2-2" />
                        )}
                      </svg>
                    </button>
                  </div>
                  {route !== '' && stored?.configured !== true && (
                                            <p className="side-note warn">
                      Env var not detected. Enter an API key, or configure <code>{providerRef(route, state)}</code> in your env.
                    </p>
                  )}

                  <details className="nsrow">
                    <summary>
                      <span className="panel-name small">Customized settings</span>
                    </summary>
                    <div className="custom-settings-box">
                      <label className="side-label" htmlFor="tp-base-url">
                        Base URL
                      </label>
                      <input
                        id="tp-base-url"
                        className="panel-input"
                        value={tpBaseUrl}
                        placeholder="Provider-configured endpoint"
                        onChange={(e) => setTpBaseUrl(e.target.value)}
                      />
                      <label className="side-label" htmlFor="tp-retry">
                        Retry policy
                      </label>
                      <select
                        id="tp-retry"
                        className="panel-input"
                        value={tpRetry}
                        onChange={(e) => setTpRetry(e.target.value)}
                      >
                        <option value="default">Default (Transient errors)</option>
                        <option value="none">No retries</option>
                        <option value="aggressive">Aggressive backoff</option>
                      </select>
                      <label className="side-label" htmlFor="tp-model-add">
                        Models
                      </label>
                      <div className="field-row">
                        <input
                          id="tp-model-add"
                          className="panel-input"
                          value={tpModelDraft}
                          placeholder="Add model id (optional)"
                          onChange={(e) => setTpModelDraft(e.target.value)}
                        />
                        <button
                          className="chip"
                          disabled={tpModelDraft.trim().length === 0}
                          onClick={() => {
                            setTpModels([...tpModels, tpModelDraft.trim()])
                            setTpModelDraft('')
                          }}
                        >
                          + Add model
                        </button>
                      </div>
                      {tpModels.length > 0 && (
                        <div className="panel-links">
                          {tpModels.map((m) => (
                            <span key={m} className="chip muted">
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>

                  <div className="panel-links">
                    <button
                      className="approve"
                      disabled={route === '' || key.trim().length === 0 || busy}
                      onClick={() => {
                        const target = route
                        const value = key
                        setKey('')
                        setAddingProvider(false)
                        void workbench.saveProviderKey(target, value)
                      }}
                    >
                      {busy ? 'Saving…' : 'Save key'}
                    </button>
                    <button
                      className="chip"
                      onClick={() => {
                        setAddingProvider(false)
                        setKey('')
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="side-note">
                    Connect a relay, self-hosted server, or any OpenAI- or Anthropic-compatible endpoint.
                  </p>
                  <label className="side-label" htmlFor="custom-prov-id">
                    Provider ID
                  </label>
                  <input
                    id="custom-prov-id"
                    className="panel-input"
                    value={customId}
                    spellCheck={false}
                    placeholder="acme-gateway"
                    onChange={(e) => setCustomId(e.target.value)}
                  />
                  <label className="side-label" htmlFor="custom-prov-name">
                    Display name
                  </label>
                  <input
                    id="custom-prov-name"
                    className="panel-input"
                    value={customName}
                    placeholder="Display name"
                    onChange={(e) => setCustomName(e.target.value)}
                  />
                  <label className="side-label" htmlFor="custom-prov-url">
                    Base URL
                  </label>
                  <input
                    id="custom-prov-url"
                    className="panel-input"
                    value={customBaseUrl}
                    spellCheck={false}
                    placeholder="https://gateway.example/v1"
                    onChange={(e) => setCustomBaseUrl(e.target.value)}
                  />
                  <label className="side-label" htmlFor="custom-prov-proto">
                    API protocol
                  </label>
                  <select
                    id="custom-prov-proto"
                    className="panel-input"
                    value={customProtocol}
                    onChange={(e) => setCustomProtocol(e.target.value)}
                  >
                    {PI_AI_PROTOCOLS.map((protocol) => (
                      <option key={protocol.id} value={protocol.id}>
                        {protocol.name}
                      </option>
                    ))}
                  </select>
                  <label className="side-label" htmlFor="custom-prov-key">
                    API key
                  </label>
                  <div className="secret-row">
                    <input
                      id="custom-prov-key"
                      className="panel-input secret-input"
                      type={customKeyReveal ? 'text' : 'password'}
                      autoComplete="off"
                      data-lpignore="true"
                      data-1p-ignore="true"
                      value={customKey}
                      placeholder="Enter your API key"
                      onChange={(e) => setCustomKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="iconbtn secret-toggle"
                      title={customKeyReveal ? 'Hide key' : 'Show key'}
                      aria-label={customKeyReveal ? 'Hide key' : 'Show key'}
                      onClick={() => setCustomKeyReveal((prev) => !prev)}
                    >
                      <svg {...svgProps} style={{ width: 14, height: 14 }}>
                        {customKeyReveal ? (
                          <path d="M1 12s3-8 7-8 7-8 7 8-3 8-7 8-7-8-7-8m7-7C5.3 5 2 7.7 2 12c0 1.1.2 2.1.7 3 .1.2.2.5.4.7.1.1.2.3.3.4.3.3.7.5 1.1.5s.8-.2 1.1-.5c.1-.1.2-.2.3-.4.1-.2.3-.5.4-.7.5-.9.7-1.9.7-3 0-4.3-3.3-7-7-7" />
                        ) : (
                          <path d="M1 12s3-8 7-8 7-8 7 8-3 8-7 8-7-8-7-8m5.8-3.5c.6-.7 1-1.6 1-2.6 0-1.1-.9-2-2-2s-2 .9-2 2 .4 1.9 1 2.6zM12 8c0-1.1-.9-2-2-2s-2 .9-2 2 .4 1.9 1 2.6 1 .8 1 1.3 0 .3-.1.5-.2.5zM1 12c0-1.1.9-2 2-2s2 .9 2 2-.9 2-2 2-2-.9-2-2" />
                        )}
                      </svg>
                    </button>
                  </div>
                  <label className="side-label" htmlFor="custom-model-add">
                    Models
                  </label>
                  <div className="field-row">
                    <input
                      id="custom-model-add"
                      className="panel-input"
                      value={customModelDraft}
                      placeholder="Add model id"
                      onChange={(e) => setCustomModelDraft(e.target.value)}
                    />
                    <button
                      className="chip"
                      disabled={customModelDraft.trim().length === 0}
                      onClick={() => {
                        setCustomModels([...customModels, customModelDraft.trim()])
                        setCustomModelDraft('')
                      }}
                    >
                      + Add model
                    </button>
                  </div>
                  {customModels.length > 0 && (
                    <div className="panel-links">
                      {customModels.map((m) => (
                        <span key={m} className="chip muted">
                          {m}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="panel-links">
                    <button
                      className="approve"
                      disabled={
                        customId.trim().length === 0 ||
                        customBaseUrl.trim().length === 0 ||
                        customModels.length === 0 ||
                        busy
                      }
                      onClick={() => {
                        setAddingProvider(false)
                        void workbench.saveCustomProvider({
                          id: customId,
                          displayName: customName,
                          baseUrl: customBaseUrl,
                          protocol: customProtocol,
                          apiKey: customKey,
                          models: customModels,
                        })
                        setCustomId('')
                        setCustomName('')
                        setCustomBaseUrl('')
                        setCustomKey('')
                        setCustomModels([])
                      }}
                    >
                      {busy ? 'Saving…' : 'Save custom API'}
                    </button>
                    <button className="chip" onClick={() => setAddingProvider(false)}>
                      Cancel
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <h2 className="panel-section">Connected providers</h2>
          {connected.length === 0 ? (
            <Empty text="No provider is connected yet. Press “+ Add provider” to store a key." />
          ) : (
            <div className="panel-list">
              {connected.map((row) => {
                const info = state.credentials?.[providerRef(row.provider, state)]
                const removable = info?.configured === true && info.writable !== false && info.source !== 'environment'
                return (
                  <div className="panel-item" key={row.provider}>
                    <div className="panel-row strong">
                      <h3 className="panel-name h3">{row.displayName}</h3>
                      <span className="panel-meta ok">{stateText(row.provider)}</span>
                      <button
                        className={confirmRemove === row.provider ? 'chip danger on' : 'chip danger'}
                        disabled={!removable}
                        title={
                          removable
                            ? 'Delete the stored key'
                            : info?.source === 'environment'
                              ? 'This key comes from the environment; remove it where it is set.'
                              : 'No stored key to remove for this route.'
                        }
                        onClick={() => setConfirmRemove(confirmRemove === row.provider ? undefined : row.provider)}
                      >
                        Remove key
                      </button>
                    </div>
                    <div className="panel-row">
                      <span className="panel-path">
                        {row.provider} · <code>{providerRef(row.provider, state)}</code>
                      </span>
                    </div>
                    {confirmRemove === row.provider && (
                      <div className="ws-confirm">
                        <span>Remove the stored key for {row.displayName}?</span>
                        <div className="rename-acts">
                          <button
                            className="chip danger"
                            disabled={busy}
                            onClick={() => {
                              setConfirmRemove(undefined)
                              void workbench.removeProviderKey(row.provider)
                            }}
                          >
                            Delete key
                          </button>
                          <button className="chip" onClick={() => setConfirmRemove(undefined)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {tab === 'routing' && (
        <>
          <h2 className="panel-section">Model routing</h2>
          <p className="side-note">
            These choices apply to every session. A session uses the route below when it opens and before each
            prompt, so you do not set routing per session. Only connected providers are listed; connect one on the
            Providers tab first.
          </p>
          {(() => {
            // Every provider the app knows, not just the Host's registered
            // routes, so the list matches the Models page and the Providers tab.
            const groups = routingProviderGroups(state)
            const managerVal =
              state.managerModel === undefined ? '' : `${state.managerModel.provider}|${state.managerModel.model}`
            const staffVal = state.staffModel === undefined ? '' : `${state.staffModel.provider}|${state.staffModel.model}`
            const renderSelect = (
              id: string,
              label: string,
              hint: string,
              value: string,
              onPick: (provider: string, model: string) => void,
            ) => {
              const known =
                value !== '' && groups.some((group) => group.models.some((m) => `${group.id}|${m.id}` === value))
              return (
                <div className="routing-group">
                  <label className="side-label" htmlFor={id}>
                    {label}
                  </label>
                  <select
                    id={id}
                    className="panel-input"
                    value={value}
                    onChange={(e) => {
                      const [provider, model] = e.target.value.split('|')
                      if (provider && model) onPick(provider, model)
                    }}
                  >
                    <option value="">Use the provider default</option>
                    {value !== '' && !known && (
                      <option value={value}>Current: {value.replace('|', ' / ')}</option>
                    )}
                    {groups.map((group) => (
                      <optgroup key={group.id} label={group.name}>
                        {group.models.map((m) => (
                          <option key={m.id} value={`${group.id}|${m.id}`}>
                            {m.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <p className="side-note">{hint}</p>
                </div>
              )
            }
            return (
              <div className="routing-tab">
                {renderSelect(
                  'settings-manager-model',
                  'Manager model',
                  'Used for the main agent in Plan mode.',
                  managerVal,
                  (p, m) => workbench.setManagerModel(p, m),
                )}
                {renderSelect(
                  'settings-staff-model',
                  'Staff model',
                  'Used for agent teams, subagents, and execution in Build mode.',
                  staffVal,
                  (p, m) => workbench.setStaffModel(p, m),
                )}
                <div className="routing-group">
                  <label className="routing-toggle">
                    <input
                      type="checkbox"
                      checked={state.poolFreeProviders}
                      onChange={(e) => workbench.setPoolFreeProviders(e.target.checked)}
                    />
                    <span>Pool free providers in one session</span>
                  </label>
                  <p className="side-note">
                    Switches to another connected free provider for the same model if one runs out of tokens during a
                    session.
                  </p>
                </div>
                {groups.length === 0 && (
                  <p className="side-note">No connected provider models yet — store a key on the Providers tab.</p>
                )}
              </div>
            )
          })()}
        </>
      )}

      {tab === 'projects' && (
        <>
          <h2 className="panel-section">Projects folder</h2>
          <div className="panel-card">
            <label className="side-label" htmlFor="projects-root">
              Default folder where new projects are created (click to open file explorer)
            </label>
            <div className="field-row">
              <input
                id="projects-root"
                className="panel-input"
                readOnly
                value={state.projectsRoot}
                placeholder="Click to choose projects folder…"
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  void workbench.pickFolder().then((path) => {
                    if (path !== null) workbench.setProjectsRoot(path)
                  })
                }}
              />
              <button
                className="chip"
                onClick={() => {
                  void workbench.pickFolder().then((path) => {
                    if (path !== null) workbench.setProjectsRoot(path)
                  })
                }}
              >
                Browse…
              </button>
            </div>
          </div>
        </>
      )}

      {tab === 'profile' && (
        <>
          <h2 className="panel-section">Profile configuration</h2>
          <div className="panel-card">
            <div className="panel-row strong">
              <span className="panel-name">Settings namespaces</span>
              <span className="panel-meta">
                {settings?.namespaces.length ?? 0} / {state.settingsWritable === true ? 'writable' : 'read only'}
              </span>
            </div>
            <div className="nslist">
              {(settings?.namespaces ?? []).map((ns) => (
                <details className="nsrow" key={ns.ns}>
                  <summary>
                    <span className="panel-name small">{ns.ns}</span>
                    <span className={ns.secrets !== undefined && ns.secrets.length > 0 ? 'panel-meta warn' : 'panel-meta'}>
                      {ns.secrets !== undefined && ns.secrets.length > 0
                        ? `${ns.secrets.length} secret(s)`
                        : (ns.applies ?? 'live')}
                    </span>
                  </summary>
                  <pre className="panel-json">{fullJson(ns.value)}</pre>
                </details>
              ))}
            </div>
          </div>
        </>
      )}
    </Page>
  )
}
