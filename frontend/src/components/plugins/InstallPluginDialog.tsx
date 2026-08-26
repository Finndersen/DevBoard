import { useState } from 'react'
import { Modal, Button, Input } from '../ui'
import { textColors, statusColors } from '../../styles/designSystem'

const PLUGIN_ID_PATTERN = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/

interface InstallPluginDialogProps {
  onInstall: (pluginId: string) => Promise<void>
  onClose: () => void
  loading: boolean
}

export function InstallPluginDialog({ onInstall, onClose, loading }: InstallPluginDialogProps) {
  const [pluginId, setPluginId] = useState('')

  const isValid = PLUGIN_ID_PATTERN.test(pluginId)
  const showValidationError = pluginId.length > 0 && !isValid

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValid) return
    await onInstall(pluginId)
  }

  return (
    <Modal isOpen onClose={onClose} title="Install Plugin">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className={`text-sm ${textColors.secondary}`}>
          Enter the plugin ID in <code className="font-mono">name@marketplace</code> format.
        </p>
        <Input
          label="Plugin ID"
          value={pluginId}
          onChange={e => setPluginId(e.target.value)}
          placeholder="my-plugin@marketplace"
          disabled={loading}
          autoFocus
        />
        {showValidationError && (
          <p className={`text-sm ${statusColors.error.text}`}>
            Plugin ID must be in <code className="font-mono">name@marketplace</code> format.
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button type="submit" disabled={!isValid || loading} loading={loading}>
            Install
          </Button>
        </div>
      </form>
    </Modal>
  )
}
