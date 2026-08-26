import { textColors, statusColors, hoverColors, selectionColors } from '../../styles/designSystem'
import type { ClaudePlugin } from '../../lib/api'
import { pluginDisplayName } from './pluginUtils'

interface PluginListProps {
  plugins: ClaudePlugin[]
  selectedId: string | null
  onSelect: (plugin: ClaudePlugin) => void
}

export function PluginList({ plugins, selectedId, onSelect }: PluginListProps) {
  if (plugins.length === 0) {
    return (
      <div className="text-center py-8 px-4">
        <p className={`text-sm ${textColors.secondary}`}>No plugins installed</p>
      </div>
    )
  }

  return (
    <div className="divide-y divide-gray-200 dark:divide-gray-700">
      {plugins.map(plugin => (
        <button
          key={plugin.id}
          onClick={() => onSelect(plugin)}
          className={`w-full text-left px-4 py-3 ${hoverColors.subtle} transition-colors ${
            selectedId === plugin.id
              ? `${selectionColors.rowBg} ${selectionColors.rowBorder}`
              : ''
          }`}
        >
          <div className={`font-medium text-sm ${textColors.primary} truncate mb-1`}>
            {pluginDisplayName(plugin.id)}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-xs px-1.5 py-0.5 rounded font-medium border ${
                plugin.enabled
                  ? `${statusColors.success.bg} ${statusColors.success.text} ${statusColors.success.border}`
                  : `${statusColors.error.bg} ${statusColors.error.text} ${statusColors.error.border}`
              }`}
            >
              {plugin.enabled ? 'enabled' : 'disabled'}
            </span>
            <span className={`text-xs px-1.5 py-0.5 rounded border ${statusColors.info.bg} ${statusColors.info.text} ${statusColors.info.border}`}>
              {plugin.scope}
            </span>
            <span className={`text-xs ${textColors.muted}`}>v{plugin.version}</span>
          </div>
        </button>
      ))}
    </div>
  )
}
