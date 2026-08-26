import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'

export type ViewType = 'task' | 'project' | 'codebase' | 'settings' | 'home' | 'mcp-servers' | 'claude-code' | 'tasks-list' | 'projects-list' | 'codebases-list' | 'events-list' | 'background-agents-list' | 'background-agent-detail' | 'background-agent-edit' | 'background-agent-run' | 'plugins'

export type ActivityStatus =
  | { type: 'idle' }
  | { type: 'new_messages'; count: number }
  | { type: 'agent_working' }
  | { type: 'action_required' }

export interface CachedViewState {
  id: string
  type: ViewType
  entityId: string
  title: string
  activityStatus: ActivityStatus
  hasDraft: boolean
  lastActivity: Date
}

export interface ModalDraft {
  type: 'task' | 'project_conversation'
  formData: Record<string, unknown>
  previewLabel: string
  createdAt: number
  isCreating?: boolean
  creationError?: string | null
}

const MAX_CACHED_VIEWS = 12

interface UIState {
  cachedViews: CachedViewState[]
  activeViewId: string | null
  navigationCompactMode: boolean
  conversationsVersion: number
  tasksVersion: number
  draftMessages: Record<string, string>
  shouldPushHistory: boolean
  modalDrafts: Record<string, ModalDraft>
  openModalDraft: string | null
  conversationsPanelCollapsed: boolean
  expandedPanel: 'chat' | 'details'
  unreadConversationIds: number[]
}

interface UIActions {
  // View cache management
  navigateTo: (viewData: Omit<CachedViewState, 'id' | 'activityStatus' | 'hasDraft' | 'lastActivity'>, options?: { fromUrlSync?: boolean }) => string
  evictView: (viewId: string) => void
  switchTab: (viewId: string, options?: { fromUrlSync?: boolean }) => void
  updateView: (viewId: string, updates: Partial<Omit<CachedViewState, 'id'>>) => void

  // Navigation menu
  setNavigationCompactMode: (compact: boolean) => void
  toggleNavigationCompactMode: () => void

  // Conversations
  invalidateConversations: () => void

  // Tasks
  invalidateTasks: () => void

  // Modal drafts
  saveModalDraft: (draftId: string, draft: ModalDraft) => void
  removeModalDraft: (draftId: string) => void
  setOpenModalDraft: (draftId: string | null) => void
  createAndOpenDraft: (type: 'task' | 'project_conversation', initialFormData?: Record<string, unknown>) => string
  startTaskCreation: (draftId: string) => void
  completeTaskCreation: (draftId: string) => void
  failTaskCreation: (draftId: string, error: string) => void
  openExistingDraft: (draftId: string) => void

  // Create task modal (deprecated, kept for compatibility with draft system)
  openCreateTaskModal: () => void
  closeCreateTaskModal: () => void

  // Conversations panel
  toggleConversationsPanel: () => void

  // Panel toggle (chat ↔ details)
  setExpandedPanel: (panel: 'chat' | 'details') => void

  // Unread conversations
  addUnreadConversation: (id: number) => void
  removeUnreadConversation: (id: number) => void
  clearUnreadConversations: () => void

  // Activity status updates
  setViewActivityStatus: (viewId: string, status: ActivityStatus) => void
  updateViewActivity: (viewId: string) => void

  // Draft messages
  setHasDraft: (viewType: ViewType, entityId: string, hasDraft: boolean) => void
  saveDraftText: (conversationId: number, text: string) => void
  getDraftMessage: (conversationId: number) => string
  clearDraftMessage: (conversationId: number, viewType: ViewType, entityId: string) => void

  // Utilities
  findViewByEntity: (type: ViewType, entityId: string) => CachedViewState | undefined
  getActiveView: () => CachedViewState | undefined
}

type UIStore = UIState & UIActions

const STORAGE_KEY = 'devboard-ui-state'

function draftKey(conversationId: number): string {
  return `conversation:${conversationId}`
}

export const useUIStore = create<UIStore>()(
  persist(
    immer((set, get) => ({
      // Initial state
      cachedViews: [],
      activeViewId: null,
      navigationCompactMode: false,
      conversationsVersion: 0,
      tasksVersion: 0,
      draftMessages: {},
      shouldPushHistory: false,
      modalDrafts: {},
      openModalDraft: null,
      conversationsPanelCollapsed: false,
      expandedPanel: 'chat' as const,
      unreadConversationIds: [],

      // View cache management actions
      navigateTo: (viewData, options = {}) => {
        const state = get()

        // Check if view already exists for this entity
        const existingView = state.findViewByEntity(viewData.type, viewData.entityId)
        if (existingView) {
          // Switch to existing view instead of creating duplicate
          set((draft) => {
            const wasActive = draft.activeViewId === existingView.id
            draft.activeViewId = existingView.id
            if (!options.fromUrlSync) {
              draft.shouldPushHistory = !wasActive
            }
            const view = draft.cachedViews.find(v => v.id === existingView.id)
            if (view) {
              view.lastActivity = new Date()
            }
          })
          return existingView.id
        }

        // Create new view
        const newViewId = `view-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
        const newView: CachedViewState = {
          ...viewData,
          id: newViewId,
          activityStatus: { type: 'idle' },
          hasDraft: false,
          lastActivity: new Date()
        }

        set((draft) => {
          // LRU eviction: if cache is full, evict least recently used non-draft entry
          if (draft.cachedViews.length >= MAX_CACHED_VIEWS) {
            const candidates = draft.cachedViews
              .filter(v => !v.hasDraft && v.id !== draft.activeViewId)
              .sort((a, b) => new Date(a.lastActivity).getTime() - new Date(b.lastActivity).getTime())

            if (candidates.length > 0) {
              const evictIdx = draft.cachedViews.findIndex(v => v.id === candidates[0].id)
              if (evictIdx !== -1) {
                draft.cachedViews.splice(evictIdx, 1)
              }
            }
            // If all entries are draft-pinned, allow cache to exceed max size
          }

          draft.cachedViews.push(newView)
          draft.activeViewId = newViewId
          if (!options.fromUrlSync) {
            draft.shouldPushHistory = true
          }
        })

        return newViewId
      },

      evictView: (viewId) => {
        set((draft) => {
          const viewIndex = draft.cachedViews.findIndex(v => v.id === viewId)
          if (viewIndex === -1) return

          draft.cachedViews.splice(viewIndex, 1)

          if (draft.activeViewId === viewId) {
            if (draft.cachedViews.length === 0) {
              draft.activeViewId = null
            } else {
              draft.shouldPushHistory = false
              if (viewIndex >= draft.cachedViews.length) {
                draft.activeViewId = draft.cachedViews[draft.cachedViews.length - 1].id
              } else {
                draft.activeViewId = draft.cachedViews[viewIndex].id
              }
            }
          }
        })
      },

      switchTab: (viewId, options = {}) => {
        set((draft) => {
          const view = draft.cachedViews.find(v => v.id === viewId)
          if (view) {
            const wasActive = draft.activeViewId === viewId
            draft.activeViewId = viewId
            if (!options.fromUrlSync) {
              draft.shouldPushHistory = !wasActive
            }
            view.lastActivity = new Date()
          }
        })
      },

      updateView: (viewId, updates) => {
        set((draft) => {
          const view = draft.cachedViews.find(v => v.id === viewId)
          if (view) {
            Object.assign(view, updates)
          }
        })
      },

      // Navigation menu
      setNavigationCompactMode: (compact) => {
        set((draft) => {
          draft.navigationCompactMode = compact
        })
      },

      toggleNavigationCompactMode: () => {
        set((draft) => {
          draft.navigationCompactMode = !draft.navigationCompactMode
        })
      },

      invalidateConversations: () => {
        set((draft) => {
          draft.conversationsVersion += 1
        })
      },

      invalidateTasks: () => {
        set((draft) => {
          draft.tasksVersion += 1
        })
      },

      // Modal drafts
      saveModalDraft: (draftId, draft) => {
        set((state) => {
          // Replace form data but preserve creation-state fields managed by dedicated actions
          const existing = state.modalDrafts[draftId]
          state.modalDrafts[draftId] = {
            ...draft,
            isCreating: existing?.isCreating,
            creationError: existing?.creationError,
          }
        })
      },

      removeModalDraft: (draftId) => {
        set((state) => {
          delete state.modalDrafts[draftId]
          if (state.openModalDraft === draftId) {
            state.openModalDraft = null
          }
        })
      },

      setOpenModalDraft: (draftId) => {
        set((state) => {
          state.openModalDraft = draftId
        })
      },

      createAndOpenDraft: (type, initialFormData = {}) => {
        const draftId = `draft-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
        const previewLabel = type === 'task'
          ? (initialFormData.prompt as string)?.slice(0, 30) || type
          : (initialFormData.projectId as string) || type

        const newDraft: ModalDraft = {
          type,
          formData: initialFormData,
          previewLabel,
          createdAt: Date.now()
        }

        set((state) => {
          state.modalDrafts[draftId] = newDraft
          state.openModalDraft = draftId
        })

        return draftId
      },

      startTaskCreation: (draftId) => {
        set((state) => {
          const draft = state.modalDrafts[draftId]
          if (draft) {
            draft.isCreating = true
            draft.creationError = null
          }
        })
      },

      completeTaskCreation: (draftId) => {
        set((state) => {
          delete state.modalDrafts[draftId]
          if (state.openModalDraft === draftId) {
            state.openModalDraft = null
          }
        })
      },

      failTaskCreation: (draftId, error) => {
        set((state) => {
          const draft = state.modalDrafts[draftId]
          if (draft) {
            draft.isCreating = false
            draft.creationError = error
          }
        })
      },

      openExistingDraft: (draftId) => {
        set((state) => {
          state.openModalDraft = draftId
          const draft = state.modalDrafts[draftId]
          if (draft) {
            draft.isCreating = false
            draft.creationError = null
          }
        })
      },

      openCreateTaskModal: () => {
        const state = get()
        // If there's no open modal draft or it's not a task draft, create a new one
        if (state.openModalDraft === null || state.modalDrafts[state.openModalDraft]?.type !== 'task') {
          state.createAndOpenDraft('task')
        }
        // If there's already an open task draft, do nothing (it's already open)
      },

      closeCreateTaskModal: () => {
        set((draft) => {
          draft.openModalDraft = null
        })
      },

      toggleConversationsPanel: () => {
        set((draft) => {
          draft.conversationsPanelCollapsed = !draft.conversationsPanelCollapsed
        })
      },

      setExpandedPanel: (panel) => {
        set((draft) => {
          draft.expandedPanel = panel
        })
      },

      addUnreadConversation: (id) => {
        set((draft) => {
          if (!draft.unreadConversationIds.includes(id)) {
            draft.unreadConversationIds.push(id)
          }
        })
      },

      removeUnreadConversation: (id) => {
        set((draft) => {
          const idx = draft.unreadConversationIds.indexOf(id)
          if (idx !== -1) {
            draft.unreadConversationIds.splice(idx, 1)
          }
        })
      },

      clearUnreadConversations: () => {
        set((draft) => {
          draft.unreadConversationIds = []
        })
      },

      // Activity status
      setViewActivityStatus: (viewId, status) => {
        set((draft) => {
          const view = draft.cachedViews.find(v => v.id === viewId)
          if (view) {
            view.activityStatus = status
            view.lastActivity = new Date()
          }
        })
      },

      updateViewActivity: (viewId) => {
        set((draft) => {
          const view = draft.cachedViews.find(v => v.id === viewId)
          if (view) {
            view.lastActivity = new Date()
          }
        })
      },

      // Draft messages
      setHasDraft: (viewType, entityId, hasDraft) => {
        set((draft) => {
          const view = draft.cachedViews.find(v => v.type === viewType && v.entityId === entityId)
          if (view && view.hasDraft !== hasDraft) {
            view.hasDraft = hasDraft
          }
        })
      },

      saveDraftText: (conversationId, text) => {
        set((draft) => {
          const key = draftKey(conversationId)
          if (text) {
            draft.draftMessages[key] = text
          } else {
            delete draft.draftMessages[key]
          }
        })
      },

      getDraftMessage: (conversationId) => {
        return get().draftMessages[draftKey(conversationId)] ?? ''
      },

      clearDraftMessage: (conversationId, viewType, entityId) => {
        set((draft) => {
          const key = draftKey(conversationId)
          delete draft.draftMessages[key]
          const view = draft.cachedViews.find(v => v.type === viewType && v.entityId === entityId)
          if (view) {
            view.hasDraft = false
          }
        })
      },

      // Utilities
      findViewByEntity: (type, entityId) => {
        return get().cachedViews.find(v => v.type === type && v.entityId === entityId)
      },

      getActiveView: () => {
        const state = get()
        return state.cachedViews.find(v => v.id === state.activeViewId)
      }
    })),
    {
      name: STORAGE_KEY,
      partialize: (state) => ({
        navigationCompactMode: state.navigationCompactMode,
        draftMessages: state.draftMessages,
        // Strip in-flight creation state so a page reload doesn't leave
        // unresolvable spinning ghost entries
        modalDrafts: Object.fromEntries(
          Object.entries(state.modalDrafts).map(([id, draft]) => [
            id,
            { ...draft, isCreating: undefined, creationError: undefined },
          ])
        ),
        conversationsPanelCollapsed: state.conversationsPanelCollapsed,
        expandedPanel: state.expandedPanel,
      }),
    }
  )
)
