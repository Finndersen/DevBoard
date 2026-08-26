import { Modal } from '../ui'
import { textColors, surfaces, borderColors, loadingSpinner } from '../../styles/designSystem'

interface PluginDetailsModalProps {
  pluginId: string
  text: string | null
  loading: boolean
  onClose: () => void
}

export function PluginDetailsModal({ pluginId, text, loading, onClose }: PluginDetailsModalProps) {
  return (
    <Modal isOpen onClose={onClose} title={`Plugin Details: ${pluginId}`} maxWidth="3xl">
      {loading ? (
        <div className="flex justify-center py-8">
          <div className={loadingSpinner} />
        </div>
      ) : (
        <div className={`${surfaces.sunken} border ${borderColors.default} rounded-lg p-4 overflow-auto max-h-[60vh]`}>
          <pre className={`text-sm font-mono ${textColors.primary} whitespace-pre-wrap`}>
            {text || '(no details available)'}
          </pre>
        </div>
      )}
    </Modal>
  )
}
