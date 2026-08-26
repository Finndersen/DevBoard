import { useState } from 'react'
import { Button } from '../ui'
import { textColors, borderColors, surfaces } from '../../styles/designSystem'
import type { ClaudePlugin } from '../../lib/api'
import { pluginDisplayName } from './pluginUtils'

interface PluginDetailProps {
  plugin: ClaudePlugin
  actionLoading: boolean
  onEnable: () => void
  onDisable: () => void
  onUninstall: () => void
  onViewDetails: () => void
}

function formatDate(iso: string | null): string {
  if (!iso) return 'Unknown'
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function PluginDetail({
  plugin,
  actionLoading,
  onEnable,
  onDisable,
  onUninstall,
  onViewDetails,
}: PluginDetailProps) {
  const [confirmUninstall, setConfirmUninstall] = useState(false)

  const handleUninstall = () => {
    if (confirmUninstall) {
      onUninstall()
      setConfirmUninstall(false)
    } else {
      setConfirmUninstall(true)
    }
  }

  const mcpServerEntries = plugin.mcp_servers ? Object.entries(plugin.mcp_servers) : []

  return (
    <div className="p-6 overflow-y-auto h-full">
      <h2 className={`text-lg font-semibold ${textColors.primary} mb-1`}>
        {pluginDisplayName(plugin.id)}
      </h2>
      <p className={`text-sm ${textColors.muted} mb-5`}>{plugin.id}</p>

      <div className={`border ${borderColors.default} rounded-lg p-4 mb-5`}>
        <div className="space-y-2">
          <DetailRow label="Version" value={plugin.version} />
          <DetailRow label="Scope" value={plugin.scope} />
          <DetailRow label="Installed" value={formatDate(plugin.installed_at)} />
          <DetailRow label="Last Updated" value={formatDate(plugin.last_updated)} />
          <DetailRow
            label="Install Path"
            value={plugin.install_path}
            valueClassName={`text-xs ${textColors.muted} break-all`}
          />
        </div>
      </div>

      {mcpServerEntries.length > 0 && (
        <div className={`border ${borderColors.default} rounded-lg p-4 mb-5`}>
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${textColors.secondary} mb-2`}>
            MCP Servers Provided
          </h3>
          <div className={`${surfaces.sunken} rounded p-3 space-y-1`}>
            {mcpServerEntries.map(([name, config]) => {
              const serverType = (config as Record<string, unknown>)?.type as string | undefined
              return (
                <p key={name} className={`text-sm ${textColors.secondary}`}>
                  • {name}{serverType ? ` (${serverType})` : ''}
                </p>
              )
            })}
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {plugin.enabled ? (
          <Button
            variant="secondary"
            onClick={onDisable}
            loading={actionLoading}
            disabled={actionLoading}
          >
            Disable
          </Button>
        ) : (
          <Button
            onClick={onEnable}
            loading={actionLoading}
            disabled={actionLoading}
          >
            Enable
          </Button>
        )}
        <Button variant="secondary" onClick={onViewDetails} disabled={actionLoading}>
          View Details
        </Button>
        {confirmUninstall ? (
          <div className="flex gap-2 items-center">
            <span className={`text-sm ${textColors.secondary}`}>Are you sure?</span>
            <Button
              variant="outline"
              className="text-red-600 dark:text-red-400 border-red-300 dark:border-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
              onClick={handleUninstall}
              loading={actionLoading}
              disabled={actionLoading}
            >
              Confirm Uninstall
            </Button>
            <Button variant="ghost" onClick={() => setConfirmUninstall(false)} disabled={actionLoading}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            className="text-red-600 dark:text-red-400 border-red-300 dark:border-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
            onClick={handleUninstall}
            disabled={actionLoading}
          >
            Uninstall
          </Button>
        )}
      </div>
    </div>
  )
}

function DetailRow({
  label,
  value,
  valueClassName,
}: {
  label: string
  value: string
  valueClassName?: string
}) {
  return (
    <div className="flex gap-3 text-sm">
      <span className={`${textColors.secondary} w-28 flex-shrink-0`}>{label}</span>
      <span className={valueClassName ?? textColors.primary}>{value}</span>
    </div>
  )
}
