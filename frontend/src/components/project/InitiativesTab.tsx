import { useState, useEffect, useMemo, useCallback } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { PlusIcon, PencilIcon, CheckCircleIcon } from '@heroicons/react/24/outline'
import { useInitiatives, useCreateInitiative, useUpdateInitiative, useCompleteInitiative, useModal } from '../../hooks'
import { useAllTasks } from '../../hooks'
import { Button, Input, Modal, Textarea } from '../ui'
import { textColors, borderColors, surfaces, hoverColors, loadingSpinner, taskStatusColors } from '../../styles/designSystem'
import { TaskStatus } from '../../lib/api'
import type { Initiative, TaskListItem } from '../../lib/api'

interface InitiativesTabProps {
  projectId: number | string
}

const ALL_STATUS_ORDER: TaskStatus[] = [
  TaskStatus.PLANNING,
  TaskStatus.IMPLEMENTING,
  TaskStatus.PR_OPEN,
  TaskStatus.MERGED,
  TaskStatus.COMPLETE,
]

const STATUS_LABELS: Record<TaskStatus, string> = {
  [TaskStatus.PLANNING]: 'Planning',
  [TaskStatus.IMPLEMENTING]: 'Implementing',
  [TaskStatus.PR_OPEN]: 'PR Open',
  [TaskStatus.MERGED]: 'Merged',
  [TaskStatus.COMPLETE]: 'Complete',
}

const DIMMED_STATUSES = new Set<TaskStatus>([TaskStatus.MERGED, TaskStatus.COMPLETE])

interface InitiativeFormState {
  name: string
  description: string
}

function InitiativeListItem({
  initiative,
  isSelected,
  taskCounts,
  dimmed,
  onClick,
}: {
  initiative: Initiative
  isSelected: boolean
  taskCounts: { complete: number; total: number }
  dimmed: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-3 py-2.5 border-l-2 transition-colors ${dimmed ? 'opacity-60' : ''} ${
        isSelected
          ? `${borderColors.selectionLeft} ${surfaces.sunken}`
          : `border-l-transparent ${hoverColors.subtle}`
      }`}
    >
      <p className={`text-sm font-medium truncate ${isSelected ? textColors.accent : dimmed ? textColors.secondary : textColors.primary}`}>
        {initiative.name}
      </p>
      {taskCounts.total > 0 && (
        <p className={`text-xs ${textColors.muted} mt-0.5`}>
          {taskCounts.complete}/{taskCounts.total} tasks complete
        </p>
      )}
    </button>
  )
}

export default function InitiativesTab({ projectId }: InitiativesTabProps) {
  const navigate = useNavigate()

  const { data: activeInitiatives, loading: activeLoading, refetch: refetchActive } = useInitiatives(projectId)
  const { data: completedInitiatives, loading: completedLoading, refetch: refetchCompleted } = useInitiatives(projectId, { complete: true })
  const { data: tasks } = useAllTasks(Number(projectId))

  const { mutate: createInitiative, loading: creating } = useCreateInitiative()
  const { mutate: updateInitiative, loading: updating } = useUpdateInitiative()
  const { mutate: completeInitiative, loading: completing } = useCompleteInitiative()

  const createModal = useModal()
  const editModal = useModal()
  const completeModal = useModal()

  const [selectedInitiativeId, setSelectedInitiativeId] = useState<number | null>(null)
  const [createForm, setCreateForm] = useState<InitiativeFormState>({ name: '', description: '' })
  const [editForm, setEditForm] = useState<InitiativeFormState>({ name: '', description: '' })
  const [completeSummary, setCompleteSummary] = useState('')

  // Auto-select first active initiative on initial load
  useEffect(() => {
    if (selectedInitiativeId === null && activeInitiatives && activeInitiatives.length > 0) {
      setSelectedInitiativeId(activeInitiatives[0].id)
    }
  }, [activeInitiatives, selectedInitiativeId])

  const refetchAll = useCallback(async () => {
    await Promise.all([refetchActive(), refetchCompleted()])
  }, [refetchActive, refetchCompleted])

  const allInitiatives = useMemo(
    () => [...(activeInitiatives ?? []), ...(completedInitiatives ?? [])],
    [activeInitiatives, completedInitiatives]
  )

  const selectedInitiative = useMemo(
    () => allInitiatives.find(i => i.id === selectedInitiativeId) ?? null,
    [allInitiatives, selectedInitiativeId]
  )

  const initiativeTasks = useMemo((): TaskListItem[] => {
    if (!tasks || !selectedInitiativeId) return []
    return tasks.filter(t => t.initiative_id === selectedInitiativeId)
  }, [tasks, selectedInitiativeId])

  const tasksByStatus = useMemo(() => {
    const map = new Map<TaskStatus, TaskListItem[]>()
    for (const status of ALL_STATUS_ORDER) {
      map.set(status, [])
    }
    for (const task of initiativeTasks) {
      map.get(task.status)?.push(task)
    }
    return map
  }, [initiativeTasks])

  const getInitiativeTaskCounts = useCallback(
    (initiativeId: number) => {
      if (!tasks) return { complete: 0, total: 0 }
      const iTasks = tasks.filter(t => t.initiative_id === initiativeId)
      return {
        complete: iTasks.filter(t => t.status === TaskStatus.COMPLETE).length,
        total: iTasks.length,
      }
    },
    [tasks]
  )

  const handleCreateSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      const newInitiative = await createInitiative({ projectId, initiative: createForm })
      await refetchAll()
      setCreateForm({ name: '', description: '' })
      createModal.close()
      if (newInitiative) {
        setSelectedInitiativeId(newInitiative.id)
      }
    },
    [createInitiative, projectId, createForm, refetchAll, createModal]
  )

  const handleEditOpen = useCallback(() => {
    if (!selectedInitiative) return
    setEditForm({ name: selectedInitiative.name, description: selectedInitiative.description })
    editModal.open()
  }, [selectedInitiative, editModal])

  const handleEditSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      if (!selectedInitiative) return
      await updateInitiative({ projectId, initiativeId: selectedInitiative.id, update: editForm })
      await refetchAll()
      editModal.close()
    },
    [updateInitiative, projectId, selectedInitiative, editForm, refetchAll, editModal]
  )

  const handleCompleteSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      if (!selectedInitiative) return
      const remaining = (activeInitiatives ?? []).filter(i => i.id !== selectedInitiative.id)
      await completeInitiative({ projectId, initiativeId: selectedInitiative.id, summary: completeSummary })
      await refetchAll()
      setCompleteSummary('')
      completeModal.close()
      setSelectedInitiativeId(remaining.length > 0 ? remaining[0].id : null)
    },
    [completeInitiative, projectId, selectedInitiative, completeSummary, completeModal, refetchAll, activeInitiatives]
  )

  const loading = activeLoading || completedLoading
  const hasNoInitiatives =
    !loading &&
    (!activeInitiatives || activeInitiatives.length === 0) &&
    (!completedInitiatives || completedInitiatives.length === 0)

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Left panel — initiative list */}
      <div className={`w-60 flex-shrink-0 border-r ${borderColors.default} flex flex-col overflow-hidden`}>
        <div className={`p-3 border-b ${borderColors.default} flex-shrink-0`}>
          <Button onClick={createModal.open} size="sm" className="w-full" icon={<PlusIcon />}>
            Create Initiative
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-6">
              <div className={loadingSpinner}></div>
            </div>
          ) : hasNoInitiatives ? (
            <div className="p-4 text-center">
              <p className={`text-sm ${textColors.muted} italic`}>No initiatives yet.</p>
            </div>
          ) : (
            <>
              {(activeInitiatives ?? []).map(initiative => (
                <InitiativeListItem
                  key={initiative.id}
                  initiative={initiative}
                  isSelected={initiative.id === selectedInitiativeId}
                  taskCounts={getInitiativeTaskCounts(initiative.id)}
                  dimmed={false}
                  onClick={() => setSelectedInitiativeId(initiative.id)}
                />
              ))}

              {(completedInitiatives ?? []).length > 0 && (
                <>
                  <div className={`px-3 py-1.5 mt-1 text-xs font-medium uppercase tracking-wide ${textColors.muted} border-t ${borderColors.default}`}>
                    Completed
                  </div>
                  {(completedInitiatives ?? []).map(initiative => (
                    <InitiativeListItem
                      key={initiative.id}
                      initiative={initiative}
                      isSelected={initiative.id === selectedInitiativeId}
                      taskCounts={getInitiativeTaskCounts(initiative.id)}
                      dimmed={true}
                      onClick={() => setSelectedInitiativeId(initiative.id)}
                    />
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Right panel — selected initiative detail */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {!selectedInitiative ? (
          <div className="flex items-center justify-center h-full">
            <p className={`text-sm ${textColors.muted} italic`}>
              {hasNoInitiatives ? 'Create an initiative to get started.' : 'Select an initiative.'}
            </p>
          </div>
        ) : (
          <>
            <div className={`p-4 border-b ${borderColors.default} flex-shrink-0`}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className={`text-lg font-semibold ${textColors.primary}`}>{selectedInitiative.name}</h2>
                  {selectedInitiative.description && (
                    <p className={`text-sm ${textColors.secondary} mt-0.5`}>{selectedInitiative.description}</p>
                  )}
                </div>
                {!selectedInitiative.complete && (
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Button onClick={handleEditOpen} variant="outline" size="sm" icon={<PencilIcon />}>
                      Edit
                    </Button>
                    <Button onClick={completeModal.open} variant="secondary" size="sm" icon={<CheckCircleIcon />}>
                      Complete
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {initiativeTasks.length === 0 ? (
                <div className="text-center py-8">
                  <p className={`text-sm ${textColors.muted} italic`}>No tasks in this initiative.</p>
                </div>
              ) : (
                ALL_STATUS_ORDER.map(status => {
                  const group = tasksByStatus.get(status) ?? []
                  if (group.length === 0) return null
                  const colors = taskStatusColors[status]
                  const dimmed = DIMMED_STATUSES.has(status)
                  return (
                    <div key={status} className={dimmed ? 'opacity-60' : undefined}>
                      <div className="flex items-center gap-2 mb-2">
                        <span className={`text-xs font-semibold uppercase tracking-wide ${colors.text}`}>
                          {STATUS_LABELS[status]}
                        </span>
                        <span className={`text-xs ${textColors.muted}`}>{group.length}</span>
                      </div>
                      <div className="space-y-1.5">
                        {group.map(task => (
                          <button
                            key={task.id}
                            onClick={() => navigate(`/tasks/${task.id}`)}
                            className={`w-full text-left px-3 py-2 rounded-md border-l-4 ${colors.border} ${surfaces.raised} ${hoverColors.default} transition-colors`}
                          >
                            <div className="flex items-center gap-2">
                              <span className={`text-xs ${textColors.muted} flex-shrink-0`}>#{task.id}</span>
                              <span className={`text-sm ${textColors.primary} truncate`}>{task.title}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </>
        )}
      </div>

      {/* Create Initiative Modal */}
      <Modal isOpen={createModal.isOpen} onClose={createModal.close} title="Create Initiative">
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <Input
            label="Name"
            value={createForm.name}
            onChange={e => setCreateForm(f => ({ ...f, name: e.target.value }))}
            placeholder="Initiative name"
            required
            autoFocus
          />
          <Textarea
            label="Description"
            value={createForm.description}
            onChange={e => setCreateForm(f => ({ ...f, description: e.target.value }))}
            placeholder="Initiative description"
            rows={4}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={createModal.close}>
              Cancel
            </Button>
            <Button type="submit" loading={creating} disabled={!createForm.name || !createForm.description}>
              Create
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Initiative Modal */}
      <Modal isOpen={editModal.isOpen} onClose={editModal.close} title="Edit Initiative">
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <Input
            label="Name"
            value={editForm.name}
            onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
            required
            autoFocus
          />
          <Textarea
            label="Description"
            value={editForm.description}
            onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
            rows={4}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={editModal.close}>
              Cancel
            </Button>
            <Button type="submit" loading={updating} disabled={!editForm.name}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Initiative Modal */}
      <Modal isOpen={completeModal.isOpen} onClose={completeModal.close} title="Complete Initiative">
        <form onSubmit={handleCompleteSubmit} className="space-y-4">
          <p className={`text-sm ${textColors.secondary}`}>
            Provide a summary of what was accomplished in this initiative.
          </p>
          <Textarea
            label="Summary"
            value={completeSummary}
            onChange={e => setCompleteSummary(e.target.value)}
            placeholder="What was accomplished..."
            rows={4}
            required
            autoFocus
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={completeModal.close}>
              Cancel
            </Button>
            <Button type="submit" loading={completing} disabled={!completeSummary}>
              Mark Complete
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
