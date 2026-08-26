import { useCallback } from 'react'
import { TaskStatus } from '../../lib/api'
import type { Task, ToolResult, SystemEvent } from '../../lib/api'
import { useToolResultHandler, useSystemEventHandler, useStreamCompleteHandler } from '../../hooks/useConversationEventHandlers'
import { useDataStore } from '../../stores/dataStore'

interface UseTaskEventHandlersParams {
  task: Task | null
  refetch: () => Promise<void>
  refetchSpecification: () => Promise<void>
  refetchImplementationPlan: () => Promise<void>
  refetchStructuredPlan: () => Promise<void>
  refreshGitStatus: () => Promise<void>
  handleDiffRefresh: (view: string) => Promise<void>
  setActiveTab: (tab: 'specification' | 'plan' | 'changes' | 'summary') => void
  diffRefreshTimeoutRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>
  markStepRunning: (stepNumber: number, conversationId: number) => void
  reconnectStream: (conversationId: number) => Promise<void>
}

export function useTaskEventHandlers({
  task,
  refetch,
  refetchSpecification,
  refetchImplementationPlan,
  refetchStructuredPlan,
  refreshGitStatus,
  handleDiffRefresh,
  setActiveTab,
  diffRefreshTimeoutRef,
  markStepRunning,
  reconnectStream,
}: UseTaskEventHandlersParams) {

  const editTaskHandler = useCallback(async (toolName: string, result: ToolResult) => {
    if (toolName === 'edit_task' || toolName.endsWith('__edit_task')) {
      try {
        await refetch()
        const parsed = JSON.parse(result.result_content)
        if (parsed?.specification_updated) {
          await refetchSpecification()
          setActiveTab('specification')
        }
      } catch (error) {
        console.error('Failed to refetch task after edit_task:', error)
      }
    }
  }, [refetch, refetchSpecification, setActiveTab])

  useToolResultHandler(editTaskHandler)

  const taskSpecificationHandler = useCallback(async (toolName: string) => {
    if (toolName.includes('edit_task_specification') || toolName.includes('set_task_specification_content')) {
      try {
        await refetchSpecification()
        setActiveTab('specification')
      } catch (error) {
        console.error('Failed to refetch task specification document:', error)
      }
    }
  }, [refetchSpecification, setActiveTab])

  useToolResultHandler(taskSpecificationHandler)

  const implementationPlanHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (toolName.includes('edit_task_implementation_plan') || toolName.includes('set_task_implementation_plan_content')) {
      try {
        await refetchImplementationPlan()
        setActiveTab('plan')
      } catch (error) {
        console.error('Failed to refetch implementation plan document:', error)
      }
    }
  }, [refetchImplementationPlan, setActiveTab])

  useToolResultHandler(implementationPlanHandler)

  const structuredPlanHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (
      toolName.includes('set_implementation_plan_steps') ||
      toolName.includes('add_implementation_step') ||
      toolName.includes('edit_implementation_step') ||
      toolName.includes('remove_implementation_step') ||
      toolName.includes('edit_implementation_plan_overview') ||
      toolName.includes('run_implementation_step_agent')
    ) {
      try {
        await refetchStructuredPlan()
        await refetch()
        setActiveTab('plan')
      } catch (error) {
        console.error('Failed to refetch structured implementation plan:', error)
      }
    }

    if (toolName.includes('run_implementation_step_agent') && task?.codebase_id) {
      if (diffRefreshTimeoutRef.current) {
        clearTimeout(diffRefreshTimeoutRef.current)
      }
      diffRefreshTimeoutRef.current = setTimeout(() => {
        handleDiffRefresh('all')
      }, 1000)
    }
  }, [refetchStructuredPlan, refetch, setActiveTab, task?.codebase_id, handleDiffRefresh, diffRefreshTimeoutRef])

  useToolResultHandler(structuredPlanHandler)

  const fileModificationHandler = useCallback((toolName: string, _result: unknown) => {
    const isFileModification = toolName === 'Edit' || toolName === 'Write'
    const isImplementing = task?.status === TaskStatus.IMPLEMENTING && task?.codebase_id

    if (isFileModification && isImplementing) {
      if (diffRefreshTimeoutRef.current) {
        clearTimeout(diffRefreshTimeoutRef.current)
      }
      diffRefreshTimeoutRef.current = setTimeout(() => {
        handleDiffRefresh('all')
      }, 1000)
    }
  }, [task?.status, task?.codebase_id, handleDiffRefresh, diffRefreshTimeoutRef])

  useToolResultHandler(fileModificationHandler)

  const taskCompletionHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (toolName.includes('merge_branch_and_finalise')) {
      await refetch()
      // After merging, the task's active conversation switches to the finalisation agent.
      // Explicitly reconnect so the new conversation stream is picked up immediately.
      const updatedTask = useDataStore.getState().tasks.get(String(task?.id))
      if (updatedTask?.conversation_id) {
        await reconnectStream(updatedTask.conversation_id)
      }
    }
  }, [refetch, task?.id, reconnectStream])

  useToolResultHandler(taskCompletionHandler)

  const createPRHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (toolName.includes('create_pull_request')) {
      await refetch()
    }
  }, [refetch])

  useToolResultHandler(createPRHandler)

  const mergePRAndCompleteHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (toolName.includes('merge_pr_and_finalise')) {
      await refetch()
      // After merging, the task's active conversation switches to the finalisation agent.
      // Explicitly reconnect so the new conversation stream is picked up immediately.
      const updatedTask = useDataStore.getState().tasks.get(String(task?.id))
      if (updatedTask?.conversation_id) {
        await reconnectStream(updatedTask.conversation_id)
      }
    }
  }, [refetch, task?.id, reconnectStream])

  useToolResultHandler(mergePRAndCompleteHandler)

  const rebaseHandler = useCallback(async (toolName: string, _result: unknown) => {
    if (toolName.includes('rebase_task_branch')) {
      await refreshGitStatus()
    }
  }, [refreshGitStatus])

  useToolResultHandler(rebaseHandler)

  const systemEventHandler = useCallback(async (event: SystemEvent) => {
    const isForThisTask = event.data?.task_id === task?.id

    if (event.sub_type === 'implementation_step_started' && isForThisTask) {
      const stepNumber = event.data?.step_number
      const conversationId = event.data?.conversation_id
      if (typeof stepNumber === 'number' && typeof conversationId === 'number') {
        markStepRunning(stepNumber, conversationId)
      }
      return
    }

    const isRelevantEventType = event.sub_type === 'task_updated' || event.sub_type === 'branch_rebased' || event.sub_type === 'workspace_allocate'

    if (isRelevantEventType && isForThisTask) {
      try {
        if (event.sub_type === 'task_updated') {
          await refetch()
        }

        if (event.sub_type === 'branch_rebased') {
          await refreshGitStatus()
        }

        if (event.sub_type === 'workspace_allocate') {
          await refreshGitStatus()
        }
      } catch (error) {
        console.error('Failed to handle system event:', error)
      }
    }
  }, [task?.id, markStepRunning, refetch, refreshGitStatus])

  useSystemEventHandler(systemEventHandler)

  const streamCompleteHandler = useCallback(async () => {
    if (task?.status === TaskStatus.IMPLEMENTING && task?.codebase_id) {
      if (diffRefreshTimeoutRef.current) {
        clearTimeout(diffRefreshTimeoutRef.current)
        diffRefreshTimeoutRef.current = null
      }
      handleDiffRefresh('all')
    }

    // Refresh git status after agent stream completes to show final state
    if (task?.codebase_id) {
      try {
        await refreshGitStatus()
      } catch (error) {
        console.error('Failed to refresh git status after stream completion:', error)
      }
    }

    // Ensure implementation step statuses reflect final state — parallel steps may have
    // completed while intermediate refetches were in-flight and read stale DB state.
    try {
      await refetchStructuredPlan()
    } catch (error) {
      console.error('Failed to refetch structured plan after stream completion:', error)
    }
  }, [task?.status, task?.codebase_id, handleDiffRefresh, diffRefreshTimeoutRef, refreshGitStatus, refetchStructuredPlan])

  useStreamCompleteHandler(streamCompleteHandler)
}
