import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { render } from '../../../test/utils'
import McpServersTab from '../McpServersTab'
import { apiClient } from '../../../lib/api'
import type { McpServer, McpServerStatusResponse } from '../../../lib/api'

const mockServers: McpServer[] = [
  {
    name: 'claude.ai Perk',
    url_or_command: 'https://claude.ai/mcp',
    status: 'connected',
    type: 'remote',
  },
  {
    name: 'datadog',
    url_or_command: 'https://mcp.datadog.com',
    status: 'needs_auth',
    type: 'remote',
  },
  {
    name: 'local-tool',
    url_or_command: '/usr/local/bin/tool',
    status: 'failed',
    type: 'local',
  },
]

/** Capture setInterval callback so tests can fire polls without real timers. */
function spyOnPolling() {
  let pollCallback: (() => Promise<void>) | undefined
  let intervalId = 0
  const setIntervalSpy = vi.spyOn(globalThis, 'setInterval').mockImplementation((fn) => {
    pollCallback = fn as () => Promise<void>
    return ++intervalId as unknown as ReturnType<typeof setInterval>
  })
  const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => {})
  return {
    firePoll: async () => {
      if (pollCallback) await act(async () => pollCallback!())
    },
    setIntervalSpy,
    clearIntervalSpy,
  }
}

describe('McpServersTab', () => {
  beforeEach(() => {
    vi.spyOn(apiClient, 'getClaudeCodeMcpServers').mockResolvedValue(mockServers)
    vi.spyOn(apiClient, 'getClaudeCodeMcpServerStatus').mockResolvedValue({
      name: 'datadog',
      status: 'needs_auth',
    } satisfies McpServerStatusResponse)
    vi.spyOn(apiClient, 'authenticateClaudeCodeMcpServer').mockResolvedValue({
      message: 'Authentication initiated',
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows descriptive loading message while fetching', () => {
    vi.spyOn(apiClient, 'getClaudeCodeMcpServers').mockReturnValue(new Promise(() => {}))
    render(<McpServersTab />)
    expect(screen.getByText(/Loading MCP server status \(this may take up to 60s\)/)).toBeInTheDocument()
  })

  it('renders servers after loading', async () => {
    render(<McpServersTab />)
    await waitFor(() => {
      expect(screen.getByText('claude.ai Perk')).toBeInTheDocument()
      expect(screen.getByText('datadog')).toBeInTheDocument()
      expect(screen.getByText('local-tool')).toBeInTheDocument()
    })
  })

  it('sorts connected rows before ones needing action or failed', async () => {
    render(<McpServersTab />)
    await waitFor(() => expect(screen.getByText('claude.ai Perk')).toBeInTheDocument())

    const rowNames = screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('cell')[0].textContent)
    expect(rowNames).toEqual(['claude.ai Perk', 'datadog', 'local-tool'])
  })

  it('shows Authenticate button only for needs_auth rows', async () => {
    render(<McpServersTab />)
    await waitFor(() => {
      expect(screen.getByText('datadog')).toBeInTheDocument()
    })

    const authenticateButtons = screen.getAllByRole('button', { name: 'Authenticate' })
    expect(authenticateButtons).toHaveLength(1)

    const datadogRow = screen.getByText('datadog').closest('tr')
    expect(datadogRow).not.toBeNull()
    expect(within(datadogRow!).getByRole('button', { name: 'Authenticate' })).toBeInTheDocument()

    const connectedRow = screen.getByText('claude.ai Perk').closest('tr')
    expect(within(connectedRow!).queryByRole('button', { name: 'Authenticate' })).toBeNull()
    const failedRow = screen.getByText('local-tool').closest('tr')
    expect(within(failedRow!).queryByRole('button', { name: 'Authenticate' })).toBeNull()
  })

  it('triggers POST and shows waiting state when Authenticate is clicked', async () => {
    const { setIntervalSpy } = spyOnPolling()
    render(<McpServersTab />)
    await waitFor(() => expect(screen.getByText('datadog')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Authenticate' }))

    expect(apiClient.authenticateClaudeCodeMcpServer).toHaveBeenCalledWith('datadog')
    expect(screen.getByText('Waiting for authentication…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Authenticate' })).toBeNull()
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 3000)
  })

  it('updates row status to Connected when poll returns connected', async () => {
    vi.spyOn(apiClient, 'getClaudeCodeMcpServerStatus').mockResolvedValue({
      name: 'datadog',
      status: 'connected',
    } satisfies McpServerStatusResponse)
    const { firePoll } = spyOnPolling()

    render(<McpServersTab />)
    await waitFor(() => expect(screen.getByText('datadog')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Authenticate' }))
    await firePoll()

    expect(screen.queryByText('Waiting for authentication…')).toBeNull()
    const datadogRow = screen.getByText('datadog').closest('tr')
    expect(within(datadogRow!).getByText(/Connected/)).toBeInTheDocument()
  })

  it('shows timeout warning and re-enables Authenticate after 20 polls with no status change', async () => {
    const { firePoll } = spyOnPolling()

    render(<McpServersTab />)
    await waitFor(() => expect(screen.getByText('datadog')).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: 'Authenticate' }))

    for (let i = 0; i < 20; i++) {
      await firePoll()
    }

    expect(screen.getByText(/Authentication timed out/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Authenticate' })).toBeInTheDocument()
  })
})
