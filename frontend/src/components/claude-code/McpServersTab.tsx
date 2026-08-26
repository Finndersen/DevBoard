import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { ArrowPathIcon } from '@heroicons/react/24/outline'
import { statusColors, textColors, borderColors } from '../../styles/designSystem'
import { apiClient } from '../../lib/api'
import type { McpServer } from '../../lib/api'

const POLL_INTERVAL_MS = 3000
const POLL_MAX_COUNT = 20

// Surface healthy connections first, then servers needing action, then failures.
const STATUS_SORT_ORDER: Record<McpServer['status'], number> = {
  connected: 0,
  needs_auth: 1,
  failed: 2,
}

export default function McpServersTab() {
  const [servers, setServers] = useState<McpServer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [authenticating, setAuthenticating] = useState<Set<string>>(new Set())
  const [authErrors, setAuthErrors] = useState<Record<string, string>>({})
  const pollIntervalsRef = useRef<Record<string, ReturnType<typeof setInterval>>>({})

  const fetchServers = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const data = await apiClient.getClaudeCodeMcpServers()
      setServers(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load MCP servers')
    } finally {
      if (isRefresh) setIsRefreshing(false)
      else setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchServers()
  }, [fetchServers])

  // Cleanup all polling intervals on unmount
  useEffect(() => {
    const intervals = pollIntervalsRef.current
    return () => {
      Object.values(intervals).forEach(clearInterval)
    }
  }, [])

  const stopPolling = useCallback((name: string) => {
    if (pollIntervalsRef.current[name]) {
      clearInterval(pollIntervalsRef.current[name])
      delete pollIntervalsRef.current[name]
    }
  }, [])

  const handleAuthenticate = useCallback(
    async (serverName: string) => {
      setAuthenticating((prev) => new Set(prev).add(serverName))
      setAuthErrors((prev) => {
        const next = { ...prev }
        delete next[serverName]
        return next
      })

      // Fire-and-forget
      apiClient.authenticateClaudeCodeMcpServer(serverName).catch(() => {
        // Ignore — the polling loop will surface failure via needs_auth timeout
      })

      let pollCount = 0
      const interval = setInterval(async () => {
        pollCount++
        try {
          const result = await apiClient.getClaudeCodeMcpServerStatus(serverName)
          if (result.status === 'connected' || result.status === 'failed') {
            setServers((prev) =>
              prev.map((s) => (s.name === serverName ? { ...s, status: result.status } : s))
            )
            setAuthenticating((prev) => {
              const next = new Set(prev)
              next.delete(serverName)
              return next
            })
            stopPolling(serverName)
            return
          }
        } catch {
          // Continue polling on transient errors
        }

        if (pollCount >= POLL_MAX_COUNT) {
          setAuthenticating((prev) => {
            const next = new Set(prev)
            next.delete(serverName)
            return next
          })
          setAuthErrors((prev) => ({
            ...prev,
            [serverName]: 'Authentication timed out — please try again',
          }))
          stopPolling(serverName)
        }
      }, POLL_INTERVAL_MS)

      pollIntervalsRef.current[serverName] = interval
    },
    [stopPolling]
  )

  const sortedServers = useMemo(
    () =>
      [...servers].sort((a, b) => {
        const statusDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status]
        return statusDiff !== 0 ? statusDiff : a.name.localeCompare(b.name)
      }),
    [servers]
  )

  const getStatusDisplay = (status: McpServer['status']) => {
    switch (status) {
      case 'connected':
        return { icon: '✓', text: 'Connected', color: 'text-green-600 dark:text-green-400' }
      case 'needs_auth':
        return { icon: '!', text: 'Needs authentication', color: 'text-amber-600 dark:text-amber-400' }
      case 'failed':
        return { icon: '✗', text: 'Failed to connect', color: 'text-red-600 dark:text-red-400' }
    }
  }

  const getTypeDisplay = (type: McpServer['type']) => {
    switch (type) {
      case 'remote':
        return { label: 'Remote', bg: 'bg-blue-100 dark:bg-blue-900/40', text: 'text-blue-700 dark:text-blue-300' }
      case 'local':
        return { label: 'Local', bg: 'bg-green-100 dark:bg-green-900/40', text: 'text-green-700 dark:text-green-300' }
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
        <p className={`text-sm ${textColors.muted}`}>Loading MCP server status (this may take up to 60s)…</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden p-6">
      <div className="flex items-center justify-between mb-4 shrink-0">
        <h3 className={`text-base font-semibold ${textColors.primary}`}>MCP Servers</h3>
        <button
          onClick={() => fetchServers(true)}
          disabled={isRefreshing}
          className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-md transition-colors"
        >
          <ArrowPathIcon className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className={`mb-4 p-3 rounded-md ${statusColors.error.bg} ${statusColors.error.border} border`}>
          <p className={statusColors.error.text}>{error}</p>
        </div>
      )}

      {servers.length === 0 ? (
        <div className={`flex items-center justify-center flex-1 ${textColors.muted}`}>
          <p>No MCP servers configured</p>
        </div>
      ) : (
        <div className="flex-1 overflow-auto">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-gray-50 dark:bg-gray-800/50">
              <tr className={`border-b ${borderColors.default}`}>
                <th className={`text-left px-4 py-2 font-medium ${textColors.muted}`}>Name</th>
                <th className={`text-left px-4 py-2 font-medium ${textColors.muted}`}>Type</th>
                <th className={`text-left px-4 py-2 font-medium ${textColors.muted}`}>URL / Command</th>
                <th className={`text-left px-4 py-2 font-medium ${textColors.muted}`}>Status</th>
                <th className={`text-left px-4 py-2 font-medium ${textColors.muted}`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedServers.map((server) => {
                const statusDisplay = getStatusDisplay(server.status)
                const typeDisplay = getTypeDisplay(server.type)
                const isAuthenticating = authenticating.has(server.name)
                const authError = authErrors[server.name]
                return (
                  <tr key={server.name} className={`border-b ${borderColors.default} hover:bg-gray-50 dark:hover:bg-white/[0.05]`}>
                    <td className={`px-4 py-3 ${textColors.primary}`}>{server.name}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-1 text-xs font-medium rounded-md ${typeDisplay.bg} ${typeDisplay.text}`}>
                        {typeDisplay.label}
                      </span>
                    </td>
                    <td className={`px-4 py-3 text-xs ${textColors.muted} font-mono`}>{server.url_or_command}</td>
                    <td className="px-4 py-3">
                      {isAuthenticating ? (
                        <span className={`flex items-center gap-1.5 font-medium text-blue-600 dark:text-blue-400`}>
                          <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                          Waiting for authentication…
                        </span>
                      ) : (
                        <span className={`font-medium ${statusDisplay.color}`}>
                          {statusDisplay.icon} {statusDisplay.text}
                        </span>
                      )}
                      {authError && !isAuthenticating && server.status === 'needs_auth' && (
                        <p className={`mt-1 text-xs ${statusColors.warning.text}`}>{authError}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {server.status === 'needs_auth' && !isAuthenticating && (
                        <button
                          onClick={() => handleAuthenticate(server.name)}
                          className="px-2 py-1 text-xs font-medium bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 rounded-md transition-colors"
                        >
                          Authenticate
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
