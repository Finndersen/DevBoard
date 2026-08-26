import { useState, useEffect, useCallback } from 'react'
import { CubeIcon, PlusIcon } from '@heroicons/react/24/outline'
import { Button, Alert } from '../ui'
import { PluginList } from '../plugins/PluginList'
import { PluginDetail } from '../plugins/PluginDetail'
import { InstallPluginDialog } from '../plugins/InstallPluginDialog'
import { PluginDetailsModal } from '../plugins/PluginDetailsModal'
import { textColors, loadingSpinner } from '../../styles/designSystem'
import { apiClient } from '../../lib/api'
import type { ClaudePlugin } from '../../lib/api'

export default function PluginsTab() {
  const [plugins, setPlugins] = useState<ClaudePlugin[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState(false)
  const [isInstallOpen, setIsInstallOpen] = useState(false)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [detailsText, setDetailsText] = useState<string | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)

  const selectedPlugin = plugins.find(p => p.id === selectedId) ?? null

  const loadPlugins = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const data = await apiClient.listPlugins()
      setPlugins(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load plugins')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPlugins()
  }, [loadPlugins])

  // Auto-select first plugin on initial load
  useEffect(() => {
    if (plugins.length > 0 && selectedId === null) {
      setSelectedId(plugins[0].id)
    }
  }, [plugins, selectedId])

  const handleSelect = (plugin: ClaudePlugin) => {
    setSelectedId(plugin.id)
    // Close stale details modal when switching plugins
    setIsDetailsOpen(false)
    setDetailsText(null)
  }

  const reloadKeepingSelection = async () => {
    try {
      setError(null)
      const data = await apiClient.listPlugins()
      setPlugins(data)
      // Keep selection if plugin still present, otherwise clear
      if (selectedId && !data.find(p => p.id === selectedId)) {
        setSelectedId(data[0]?.id ?? null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reload plugins')
    }
  }

  const handleEnable = async () => {
    if (!selectedPlugin) return
    try {
      setActionLoading(true)
      await apiClient.enablePlugin(selectedPlugin.id)
      await reloadKeepingSelection()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enable plugin')
    } finally {
      setActionLoading(false)
    }
  }

  const handleDisable = async () => {
    if (!selectedPlugin) return
    try {
      setActionLoading(true)
      await apiClient.disablePlugin(selectedPlugin.id)
      await reloadKeepingSelection()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable plugin')
    } finally {
      setActionLoading(false)
    }
  }

  const handleUninstall = async () => {
    if (!selectedPlugin) return
    try {
      setActionLoading(true)
      await apiClient.uninstallPlugin(selectedPlugin.id)
      await reloadKeepingSelection()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to uninstall plugin')
    } finally {
      setActionLoading(false)
    }
  }

  const handleInstall = async (pluginId: string) => {
    try {
      setActionLoading(true)
      const installed = await apiClient.installPlugin(pluginId)
      setIsInstallOpen(false)
      await reloadKeepingSelection()
      if (installed?.id) {
        setSelectedId(installed.id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install plugin')
    } finally {
      setActionLoading(false)
    }
  }

  const handleViewDetails = async () => {
    if (!selectedPlugin) return
    setDetailsText(null)
    setIsDetailsOpen(true)
    try {
      setDetailsLoading(true)
      const result = await apiClient.getPluginDetails(selectedPlugin.id)
      setDetailsText(result.details)
    } catch (err) {
      setDetailsText(`Error: ${err instanceof Error ? err.message : 'Failed to load details'}`)
    } finally {
      setDetailsLoading(false)
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden p-6">
      <div className="flex items-center justify-between mb-4 shrink-0">
        <h3 className={`text-base font-semibold ${textColors.primary}`}>Plugins</h3>
        <Button onClick={() => setIsInstallOpen(true)} icon={<PlusIcon className="w-4 h-4" />}>
          Install
        </Button>
      </div>

      {error && (
        <div className="mb-4 shrink-0">
          <Alert variant="error">{error}</Alert>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden -mx-6 border-t border-gray-200 dark:border-white/[0.08]">
        {/* Left panel — plugin list */}
        <div className="w-64 border-r border-gray-200 dark:border-white/[0.08] overflow-y-auto bg-gray-50 dark:bg-gray-900">
          {loading ? (
            <div className="flex justify-center py-12">
              <div className={loadingSpinner} />
            </div>
          ) : (
            <PluginList
              plugins={plugins}
              selectedId={selectedId}
              onSelect={handleSelect}
            />
          )}
        </div>

        {/* Right panel — detail */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {selectedPlugin ? (
            <PluginDetail
              plugin={selectedPlugin}
              actionLoading={actionLoading}
              onEnable={handleEnable}
              onDisable={handleDisable}
              onUninstall={handleUninstall}
              onViewDetails={handleViewDetails}
            />
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center p-6">
              <CubeIcon className="w-16 h-16 text-gray-400 mb-4" />
              <h3 className={`text-lg font-medium ${textColors.primary} mb-2`}>
                {plugins.length === 0 && !loading ? 'No Plugins Installed' : 'Select a Plugin'}
              </h3>
              <p className={`${textColors.secondary} mb-4`}>
                {plugins.length === 0 && !loading
                  ? 'Install a plugin to add capabilities to Claude Code.'
                  : 'Select a plugin from the list to view its details.'}
              </p>
              {plugins.length === 0 && !loading && (
                <Button onClick={() => setIsInstallOpen(true)} icon={<PlusIcon className="w-4 h-4" />}>
                  Install Plugin
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {isInstallOpen && (
        <InstallPluginDialog
          onInstall={handleInstall}
          onClose={() => setIsInstallOpen(false)}
          loading={actionLoading}
        />
      )}

      {isDetailsOpen && (
        <PluginDetailsModal
          pluginId={selectedPlugin?.id ?? ''}
          text={detailsText}
          loading={detailsLoading}
          onClose={() => setIsDetailsOpen(false)}
        />
      )}
    </div>
  )
}
