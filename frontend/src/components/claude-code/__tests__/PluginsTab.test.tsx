import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor, fireEvent } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { render } from '../../../test/utils'
import { server } from '../../../test/setup'
import type { ClaudePlugin } from '../../../lib/api'
import PluginsTab from '../PluginsTab'

const mockPlugins: ClaudePlugin[] = [
  {
    id: 'engineering-core@perk',
    version: '1.8.4',
    scope: 'user',
    enabled: true,
    install_path: '~/.claude/plugins/cache/perk/engineering-core/1.8.4',
    installed_at: '2026-03-18T00:00:00Z',
    last_updated: '2026-08-21T00:00:00Z',
    mcp_servers: { incidentio: { type: 'http' } },
  },
  {
    id: 'frontend-design@perk',
    version: 'b819188',
    scope: 'user',
    enabled: false,
    install_path: '~/.claude/plugins/cache/perk/frontend-design/b819188',
    installed_at: '2026-04-01T00:00:00Z',
    last_updated: '2026-08-01T00:00:00Z',
  },
]

function setupHandlers(plugins: ClaudePlugin[] = mockPlugins) {
  server.use(
    http.get('*/api/plugins', () => HttpResponse.json(plugins)),
    http.post('*/api/plugins/:id/enable', () => new HttpResponse(null, { status: 204 })),
    http.post('*/api/plugins/:id/disable', () => new HttpResponse(null, { status: 204 })),
    http.post('*/api/plugins', async ({ request }) => {
      const body = await request.json() as { plugin_id: string }
      const newPlugin: ClaudePlugin = {
        id: body.plugin_id,
        version: '1.0.0',
        scope: 'user',
        enabled: true,
        install_path: `~/.claude/plugins/${body.plugin_id}`,
        installed_at: '2026-08-26T00:00:00Z',
        last_updated: '2026-08-26T00:00:00Z',
      }
      return HttpResponse.json(newPlugin, { status: 201 })
    }),
    http.delete('*/api/plugins/:id', () => new HttpResponse(null, { status: 204 })),
    http.get('*/api/plugins/:id/details', () =>
      HttpResponse.json({ details: 'Plugin details raw text output' }),
    ),
  )
}

function renderView() {
  return render(<PluginsTab />)
}

describe('PluginsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHandlers()
  })

  it('renders plugin list with enabled and disabled badges', async () => {
    renderView()
    await waitFor(() => {
      expect(screen.getByText('engineering-core')).toBeInTheDocument()
    })
    expect(screen.getByText('frontend-design')).toBeInTheDocument()
    expect(screen.getByText('enabled')).toBeInTheDocument()
    expect(screen.getByText('disabled')).toBeInTheDocument()
  })

  it('selecting a plugin shows the detail panel', async () => {
    renderView()
    await waitFor(() => {
      expect(screen.getByText('frontend-design')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('frontend-design'))

    await waitFor(() => {
      expect(screen.getByText('frontend-design@perk')).toBeInTheDocument()
    })
    expect(screen.getByText('Enable')).toBeInTheDocument()
  })

  it('clicking Disable calls disablePlugin and refreshes list', async () => {
    const disableSpy = vi.fn().mockImplementation(() => new HttpResponse(null, { status: 204 }))
    server.use(http.post('*/api/plugins/engineering-core%40perk/disable', disableSpy))

    renderView()
    await waitFor(() => {
      expect(screen.getByText('engineering-core')).toBeInTheDocument()
    })

    // engineering-core is selected by default (first item), its Disable button is in the detail panel
    await waitFor(() => {
      expect(screen.getByText('Disable')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Disable'))

    await waitFor(() => {
      expect(disableSpy).toHaveBeenCalled()
    })
  })

  it('clicking Enable calls enablePlugin and refreshes list', async () => {
    const enableSpy = vi.fn().mockImplementation(() => new HttpResponse(null, { status: 204 }))
    server.use(http.post('*/api/plugins/frontend-design%40perk/enable', enableSpy))

    renderView()
    await waitFor(() => {
      expect(screen.getByText('frontend-design')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('frontend-design'))

    await waitFor(() => {
      expect(screen.getByText('Enable')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Enable'))

    await waitFor(() => {
      expect(enableSpy).toHaveBeenCalled()
    })
  })

  it('install dialog rejects id without @ sign', async () => {
    renderView()
    await waitFor(() => {
      expect(screen.getByText('Install')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Install'))

    await waitFor(() => {
      expect(screen.getByText('Install Plugin')).toBeInTheDocument()
    })

    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'no-at-sign' } })

    await waitFor(() => {
      expect(screen.getByText(/must be in/)).toBeInTheDocument()
    })
    // Submit button (type=submit in dialog) should be disabled
    const submitBtn = screen.getAllByRole('button').find(b => b.getAttribute('type') === 'submit')
    expect(submitBtn).toBeDisabled()
  })

  it('install dialog accepts valid name@marketplace format', async () => {
    renderView()
    await waitFor(() => {
      expect(screen.getByText('Install')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Install'))

    await waitFor(() => {
      expect(screen.getByText('Install Plugin')).toBeInTheDocument()
    })

    const input = screen.getByRole('textbox')
    fireEvent.change(input, { target: { value: 'new-plugin@marketplace' } })

    // Validation error should not appear
    expect(screen.queryByText(/must be in/)).not.toBeInTheDocument()

    // Submit button (type=submit in dialog) should be enabled
    const submitBtn = screen.getAllByRole('button').find(b => b.getAttribute('type') === 'submit')
    expect(submitBtn).not.toBeDisabled()
  })

  it('"View Details" fetches and displays raw text in modal', async () => {
    renderView()
    await waitFor(() => {
      expect(screen.getByText('engineering-core')).toBeInTheDocument()
    })

    // engineering-core is auto-selected, View Details button is visible
    await waitFor(() => {
      expect(screen.getByText('View Details')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('View Details'))

    await waitFor(() => {
      expect(screen.getByText('Plugin details raw text output')).toBeInTheDocument()
    })
  })

  it('uninstall requires two-click confirmation then calls DELETE', async () => {
    const deleteSpy = vi.fn().mockImplementation(() => new HttpResponse(null, { status: 204 }))
    server.use(http.delete('*/api/plugins/engineering-core%40perk', deleteSpy))

    renderView()
    await waitFor(() => {
      expect(screen.getByText('Uninstall')).toBeInTheDocument()
    })

    // First click shows confirmation
    fireEvent.click(screen.getByText('Uninstall'))
    await waitFor(() => {
      expect(screen.getByText('Confirm Uninstall')).toBeInTheDocument()
    })
    expect(screen.getByText('Are you sure?')).toBeInTheDocument()
    expect(deleteSpy).not.toHaveBeenCalled()

    // Second click confirms
    fireEvent.click(screen.getByText('Confirm Uninstall'))
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalled()
    })
  })

  it('shows error alert when plugin list fails to load', async () => {
    server.use(
      http.get('*/api/plugins', () => new HttpResponse(null, { status: 500 })),
    )
    renderView()
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('renders "Unknown" instead of crashing for a plugin with no install/update timestamps', async () => {
    setupHandlers([
      {
        id: 'superset@skills-dir',
        version: '0.3.0',
        scope: 'user',
        enabled: true,
        install_path: '~/.claude/skills/superset',
        installed_at: null,
        last_updated: null,
      },
    ])
    renderView()

    await waitFor(() => {
      expect(screen.getByText('superset@skills-dir')).toBeInTheDocument()
    })
    expect(screen.getAllByText('Unknown')).toHaveLength(2)
  })
})
