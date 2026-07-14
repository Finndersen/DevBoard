import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '../../../test/setup'
import { render, mockNavigate } from '../../../test/utils'
import InitiativesTab from '../InitiativesTab'

const PROJECT_ID = 1

describe('InitiativesTab', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
  })

  it('shows empty state when there are no initiatives', async () => {
    server.use(
      http.get('*/api/projects/:projectId/initiatives', () => {
        return HttpResponse.json([])
      })
    )

    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByText('No initiatives yet.')).toBeInTheDocument()
      expect(screen.getByText('Create an initiative to get started.')).toBeInTheDocument()
    })
  })

  it('renders active initiative names in the left panel', async () => {
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByText('Active Initiative')).toBeInTheDocument()
    })
  })

  it('renders the Completed section with completed initiative names', async () => {
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByText('Completed')).toBeInTheDocument()
      expect(screen.getByText('Completed Initiative')).toBeInTheDocument()
    })
  })

  it('auto-selects the first active initiative on load', async () => {
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Active Initiative' })).toBeInTheDocument()
    })
  })

  it('opens create modal and submits new initiative', async () => {
    const user = userEvent.setup()
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /create initiative/i })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: /create initiative/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Create Initiative' })).toBeInTheDocument()
    })

    await user.type(screen.getByLabelText('Name'), 'New Initiative')
    await user.type(screen.getByLabelText('Description'), 'A new initiative description')

    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Create Initiative' })).not.toBeInTheDocument()
    })
  })

  it('opens edit modal with selected initiative name pre-populated', async () => {
    const user = userEvent.setup()
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Active Initiative' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Edit' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Edit Initiative' })).toBeInTheDocument()
    })

    expect(screen.getByDisplayValue('Active Initiative')).toBeInTheDocument()
  })

  it('opens complete modal and submits with summary', async () => {
    const user = userEvent.setup()
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Active Initiative' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Complete' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Complete Initiative' })).toBeInTheDocument()
    })

    await user.type(screen.getByLabelText('Summary'), 'All goals achieved successfully')

    await user.click(screen.getByRole('button', { name: /mark complete/i }))

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Complete Initiative' })).not.toBeInTheDocument()
    })
  })

  it('groups tasks by status with section headers for non-empty groups', async () => {
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Active Initiative' })).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(screen.getByText('Planning')).toBeInTheDocument()
      expect(screen.getByText('Implementing')).toBeInTheDocument()
      expect(screen.getByText('Merged')).toBeInTheDocument()
    })
  })

  it('wraps merged and complete task groups in an opacity-60 container', async () => {
    const { container } = render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByText('Merged Task')).toBeInTheDocument()
    })

    const dimmedGroups = container.querySelectorAll('.opacity-60')
    expect(dimmedGroups.length).toBeGreaterThan(0)

    const mergedGroup = Array.from(dimmedGroups).find(el => el.textContent?.includes('Merged'))
    expect(mergedGroup).toBeDefined()
  })

  it('navigates to task detail when a task card is clicked', async () => {
    const user = userEvent.setup()
    render(<InitiativesTab projectId={PROJECT_ID} />)

    await waitFor(() => {
      expect(screen.getByText('Planning Task')).toBeInTheDocument()
    })

    await user.click(screen.getByText('Planning Task'))

    expect(mockNavigate).toHaveBeenCalledWith('/tasks/101')
  })
})
