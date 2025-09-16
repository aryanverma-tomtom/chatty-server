/*
 * Copyright (C) 2024, Rijn Buve.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software,
 * and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions
 * of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 * THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * MCP Client Service
 * 
 * This service provides the core functionality for connecting to and communicating
 * with Model Context Protocol (MCP) servers. It handles server connections,
 * tool discovery, tool execution, and resource management.
 */

import {
  MCPServerConfig,
  MCPTool,
  MCPResource,
  JSONRPCRequest,
  JSONRPCResponse,
  MCPInitializeRequest,
  MCPInitializeResponse,
  MCPListToolsRequest,
  MCPListToolsResponse,
  MCPCallToolRequest,
  MCPCallToolResponse,
  MCPListResourcesRequest,
  MCPListResourcesResponse,
  MCPReadResourceRequest,
  MCPReadResourceResponse,
  MCPConnectionStatus,
  MCPConnectionEvent,
  MCPClientConfig,
  MCPError,
  MCPConnectionError,
  MCPTimeoutError,
  MCPToolResult
} from '@/types/mcp'

/**
 * MCP Client Service Class
 */
export class MCPClientService {
  private servers: Map<string, MCPServerConfig> = new Map()
  private connections: Map<string, WebSocket | null> = new Map()
  private requestId = 0
  private pendingRequests: Map<string | number, {
    resolve: (value: any) => void
    reject: (error: any) => void
    timeout: NodeJS.Timeout
  }> = new Map()
  
  private config: MCPClientConfig = {
    servers: [],
    defaultTimeout: 30000,
    retryAttempts: 3,
    retryDelay: 1000
  }

  private eventListeners: ((event: MCPConnectionEvent) => void)[] = []
  public readonly __instanceId = Math.random().toString(36).substr(2, 9)

  constructor(config?: Partial<MCPClientConfig>) {
    if (config) {
      this.config = { ...this.config, ...config }
    }
    this.loadServersFromConfig()
  }

  /**
   * Load servers from configuration and localStorage
   */
  private loadServersFromConfig(): void {
    // First load from initial config
    this.config.servers.forEach(server => {
      this.servers.set(server.id, { ...server, isConnected: false })
    })

    // Then load from localStorage (browser only)
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('mcp-servers')
        if (stored) {
          const storedServers: MCPServerConfig[] = JSON.parse(stored)
          console.log('MCP Client: Loading servers from localStorage:', storedServers.length)
          storedServers.forEach(server => {
            this.servers.set(server.id, { ...server, isConnected: false })
          })
        }
      } catch (error) {
        console.error('MCP Client: Failed to load servers from localStorage:', error)
      }
    }

    console.log('MCP Client: Loaded servers:', this.servers.size)
    
    // Auto-connect to servers in browser environment
    if (typeof window !== 'undefined' && this.servers.size > 0) {
      // Use setTimeout to avoid blocking constructor
      setTimeout(() => this.reconnectStoredServers(), 1000)
    }
  }

  /**
   * Reconnect to servers loaded from storage
   */
  private async reconnectStoredServers(): void {
    console.log('MCP Client: Attempting to reconnect stored servers...')
    for (const [serverId, server] of this.servers) {
      if (!server.isConnected) {
        try {
          console.log(`MCP Client: Reconnecting to server ${server.name} (${serverId})`)
          await this.connectToServer(serverId)
        } catch (error) {
          console.warn(`MCP Client: Failed to reconnect to server ${server.name}:`, error)
        }
      }
    }
  }

  /**
   * Save servers to localStorage
   */
  private saveServersToStorage(): void {
    if (typeof window !== 'undefined') {
      try {
        const servers = Array.from(this.servers.values())
        localStorage.setItem('mcp-servers', JSON.stringify(servers))
        console.log('MCP Client: Saved servers to localStorage:', servers.length)
      } catch (error) {
        console.error('MCP Client: Failed to save servers to localStorage:', error)
      }
    }
  }

  /**
   * Generate next request ID
   */
  private getNextRequestId(): number {
    return ++this.requestId
  }

  /**
   * Add event listener for connection events
   */
  public addEventListener(listener: (event: MCPConnectionEvent) => void): void {
    this.eventListeners.push(listener)
  }

  /**
   * Remove event listener
   */
  public removeEventListener(listener: (event: MCPConnectionEvent) => void): void {
    const index = this.eventListeners.indexOf(listener)
    if (index > -1) {
      this.eventListeners.splice(index, 1)
    }
  }

  /**
   * Emit connection event
   */
  private emitEvent(event: MCPConnectionEvent): void {
    this.eventListeners.forEach(listener => listener(event))
  }

  /**
   * Add a new MCP server
   */
  public async addServer(serverConfig: Omit<MCPServerConfig, 'id' | 'isConnected'>): Promise<string> {
    const id = `mcp-server-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const server: MCPServerConfig = {
      ...serverConfig,
      id,
      isConnected: false
    }
    
    this.servers.set(id, server)
    this.config.servers.push(server)
    
    // Save to localStorage
    this.saveServersToStorage()
    
    // Try to connect immediately
    try {
      await this.connectToServer(id)
    } catch (error) {
      console.warn(`Failed to connect to server ${id}:`, error)
    }
    
    return id
  }

  /**
   * Remove an MCP server
   */
  public async removeServer(serverId: string): Promise<void> {
    await this.disconnectFromServer(serverId)
    this.servers.delete(serverId)
    this.config.servers = this.config.servers.filter(s => s.id !== serverId)
    
    // Save to localStorage
    this.saveServersToStorage()
  }

  /**
   * Get all configured servers
   */
  public getServers(): MCPServerConfig[] {
    return Array.from(this.servers.values())
  }

  /**
   * Get server by ID
   */
  public getServer(serverId: string): MCPServerConfig | undefined {
    console.log('MCP Client: Looking for server ID:', serverId)
    console.log('MCP Client: Available server IDs:', Array.from(this.servers.keys()))
    const server = this.servers.get(serverId)
    console.log('MCP Client: Found server:', server ? 'YES' : 'NO')
    
    // Check if WebSocket connection is still alive
    if (server && server.isConnected) {
      const connection = this.connections.get(serverId)
      if (connection instanceof WebSocket && connection.readyState !== WebSocket.OPEN) {
        console.log(`MCP Client: Server ${serverId} marked as connected but WebSocket is not open (state: ${connection.readyState})`)
        server.isConnected = false
      }
    }
    
    return server
  }

  /**
   * Connect to an MCP server
   */
  public async connectToServer(serverId: string): Promise<void> {
    const server = this.servers.get(serverId)
    if (!server) {
      throw new MCPError(`Server ${serverId} not found`)
    }

    this.emitEvent({
      serverId,
      status: 'connecting',
      timestamp: new Date()
    })

    try {
      if (server.protocol === 'websocket') {
        await this.connectWebSocket(server)
      } else if (server.protocol === 'http') {
        await this.connectHTTP(server)
      } else {
        throw new MCPError(`Unsupported protocol: ${server.protocol}`)
      }

      // Initialize the connection
      await this.initializeConnection(serverId)
      
      // Discover tools and resources
      await this.discoverServerCapabilities(serverId)

      // Update last connected time (isConnected was already set in onopen)
      server.lastConnected = new Date()
      
      this.emitEvent({
        serverId,
        status: 'connected',
        timestamp: new Date()
      })

    } catch (error) {
      // Reset connection state on error
      server.isConnected = false
      this.connections.delete(serverId)
      this.emitEvent({
        serverId,
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date()
      })
      throw error
    }
  }

  /**
   * Connect via WebSocket
   */
  private async connectWebSocket(server: MCPServerConfig): Promise<void> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket
      
      try {
        ws = new WebSocket(server.url)
      } catch (error) {
        reject(new MCPConnectionError(`Failed to create WebSocket: ${error}`, server.id))
        return
      }
      
      const cleanup = () => {
        clearTimeout(timeoutId)
      }
      
      const timeoutId = setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
          ws.close()
          cleanup()
          reject(new MCPTimeoutError('Connection timeout', server.id, 'connect'))
        }
      }, this.config.defaultTimeout)
      
      ws.onopen = () => {
        cleanup()
        this.connections.set(server.id, ws)
        // Set connected flag immediately after WebSocket opens
        server.isConnected = true
        console.log(`WebSocket connected to ${server.url}`)
        resolve()
      }
      
      ws.onerror = (error) => {
        cleanup()
        console.error(`WebSocket error for ${server.id}:`, error)
        reject(new MCPConnectionError(`WebSocket connection failed: ${error}`, server.id))
      }
      
      ws.onmessage = (event) => {
        console.log(`WebSocket message from ${server.id}:`, event.data)
        this.handleMessage(server.id, event.data)
      }
      
      ws.onclose = (event) => {
        cleanup()
        console.log(`WebSocket closed for ${server.id}:`, event.code, event.reason)
        this.connections.delete(server.id)
        const serverConfig = this.servers.get(server.id)
        if (serverConfig) {
          serverConfig.isConnected = false
        }
        this.emitEvent({
          serverId: server.id,
          status: 'disconnected',
          timestamp: new Date()
        })
      }
    })
  }

  /**
   * Connect via HTTP (for servers that support HTTP transport)
   */
  private async connectHTTP(server: MCPServerConfig): Promise<void> {
    // For HTTP-based MCP servers, we just validate the endpoint
    try {
      const response = await fetch(server.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...server.headers
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: this.getNextRequestId(),
          method: 'ping'
        })
      })
      
      if (!response.ok && response.status !== 404) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`)
      }
      
      this.connections.set(server.id, null) // HTTP doesn't maintain persistent connections
    } catch (error) {
      throw new MCPConnectionError(`HTTP connection failed: ${error}`, server.id)
    }
  }

  /**
   * Initialize connection with server
   */
  private async initializeConnection(serverId: string): Promise<void> {
    const initRequest: MCPInitializeRequest = {
      jsonrpc: '2.0',
      id: this.getNextRequestId(),
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {
          experimental: {},
          sampling: {}
        },
        clientInfo: {
          name: 'Chatty',
          version: '1.0.0'
        }
      }
    }

    const response = await this.sendRequest<MCPInitializeResponse>(serverId, initRequest)
    
    if (response.error) {
      throw new MCPError(`Initialize failed: ${response.error.message}`, response.error.code, serverId)
    }

    console.log(`Connected to MCP server ${serverId}:`, response.result?.serverInfo)
  }

  /**
   * Discover server capabilities (tools and resources)
   */
  private async discoverServerCapabilities(serverId: string): Promise<void> {
    const server = this.servers.get(serverId)
    if (!server) return

    try {
      // Discover tools
      const toolsResponse = await this.listTools(serverId)
      server.tools = toolsResponse.tools

      // Discover resources
      try {
        const resourcesResponse = await this.listResources(serverId)
        server.resources = resourcesResponse.resources
      } catch (error) {
        // Resources might not be supported
        console.warn(`Server ${serverId} does not support resources:`, error)
      }
    } catch (error) {
      console.warn(`Failed to discover capabilities for server ${serverId}:`, error)
    }
  }

  /**
   * Disconnect from server
   */
  public async disconnectFromServer(serverId: string): Promise<void> {
    const connection = this.connections.get(serverId)
    if (connection instanceof WebSocket) {
      connection.close()
    }
    this.connections.delete(serverId)
    
    const server = this.servers.get(serverId)
    if (server) {
      server.isConnected = false
    }
  }

  /**
   * Handle incoming messages
   */
  private handleMessage(serverId: string, data: string): void {
    try {
      const message = JSON.parse(data) as JSONRPCResponse
      const pending = this.pendingRequests.get(message.id)
      
      if (pending) {
        clearTimeout(pending.timeout)
        this.pendingRequests.delete(message.id)
        
        if (message.error) {
          pending.reject(new MCPError(message.error.message, message.error.code, serverId))
        } else {
          pending.resolve(message)
        }
      }
    } catch (error) {
      console.error(`Failed to parse message from server ${serverId}:`, error)
    }
  }

  /**
   * Send request to server
   */
  private async sendRequest<T extends JSONRPCResponse>(
    serverId: string,
    request: JSONRPCRequest
  ): Promise<T> {
    const server = this.servers.get(serverId)
    const connection = this.connections.get(serverId)
    
    if (!server) {
      throw new MCPError(`Server ${serverId} not found`)
    }

    if (!server.isConnected) {
      throw new MCPError(`Server ${serverId} is not connected`)
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(request.id)
        reject(new MCPTimeoutError(`Request timeout for method ${request.method}`, serverId, request.method))
      }, this.config.defaultTimeout)

      this.pendingRequests.set(request.id, { resolve, reject, timeout })

      const message = JSON.stringify(request)

      if (connection instanceof WebSocket) {
        if (connection.readyState === WebSocket.OPEN) {
          connection.send(message)
        } else {
          reject(new MCPError(`WebSocket not ready (state: ${connection.readyState})`, undefined, serverId))
        }
      } else if (server.protocol === 'http') {
        // Handle HTTP request
        fetch(server.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...server.headers
          },
          body: message
        })
        .then(response => response.json())
        .then(data => {
          const pending = this.pendingRequests.get(request.id)
          if (pending) {
            clearTimeout(pending.timeout)
            this.pendingRequests.delete(request.id)
            pending.resolve(data)
          }
        })
        .catch(error => {
          const pending = this.pendingRequests.get(request.id)
          if (pending) {
            clearTimeout(pending.timeout)
            this.pendingRequests.delete(request.id)
            pending.reject(error)
          }
        })
      } else {
        reject(new MCPError(`No connection available for server ${serverId}`))
      }
    })
  }

  /**
   * List available tools from server
   */
  public async listTools(serverId: string): Promise<{ tools: MCPTool[] }> {
    const request: MCPListToolsRequest = {
      jsonrpc: '2.0',
      id: this.getNextRequestId(),
      method: 'tools/list'
    }

    const response = await this.sendRequest<MCPListToolsResponse>(serverId, request)
    
    if (response.error) {
      throw new MCPError(`List tools failed: ${response.error.message}`, response.error.code, serverId)
    }

    return response.result
  }

  /**
   * Call a tool on the server
   */
  public async callTool(
    serverId: string,
    toolName: string,
    args?: Record<string, any>
  ): Promise<MCPToolResult[]> {
    // Check if server exists and is connected, try to reconnect if not
    const server = this.getServer(serverId)
    if (!server) {
      throw new MCPError(`Server ${serverId} not found`)
    }
    
    if (!server.isConnected) {
      console.log(`MCP Client: Server ${serverId} not connected, attempting to reconnect...`)
      try {
        await this.connectToServer(serverId)
        console.log(`MCP Client: Successfully reconnected to server ${serverId}`)
      } catch (error) {
        console.error(`MCP Client: Failed to reconnect to server ${serverId}:`, error)
        throw new MCPError(`Server ${serverId} is not connected and reconnection failed`)
      }
    }
    
    const request: MCPCallToolRequest = {
      jsonrpc: '2.0',
      id: this.getNextRequestId(),
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: args
      }
    }

    console.log(`MCP Client: Calling tool ${toolName} on server ${serverId} with args:`, args)
    const response = await this.sendRequest<MCPCallToolResponse>(serverId, request)
    
    if (response.error) {
      throw new MCPError(`Tool call failed: ${response.error.message}`, response.error.code, serverId)
    }

    console.log(`MCP Client: Tool ${toolName} executed successfully, results:`, response.result.content)
    return response.result.content
  }

  /**
   * List available resources from server
   */
  public async listResources(serverId: string): Promise<{ resources: MCPResource[] }> {
    const request: MCPListResourcesRequest = {
      jsonrpc: '2.0',
      id: this.getNextRequestId(),
      method: 'resources/list'
    }

    const response = await this.sendRequest<MCPListResourcesResponse>(serverId, request)
    
    if (response.error) {
      throw new MCPError(`List resources failed: ${response.error.message}`, response.error.code, serverId)
    }

    return response.result
  }

  /**
   * Read a resource from server
   */
  public async readResource(serverId: string, uri: string): Promise<any> {
    const request: MCPReadResourceRequest = {
      jsonrpc: '2.0',
      id: this.getNextRequestId(),
      method: 'resources/read',
      params: { uri }
    }

    const response = await this.sendRequest<MCPReadResourceResponse>(serverId, request)
    
    if (response.error) {
      throw new MCPError(`Read resource failed: ${response.error.message}`, response.error.code, serverId)
    }

    return response.result
  }

  /**
   * Get all available tools from all connected servers
   */
  public getAllTools(): Array<MCPTool & { serverId: string; serverName: string; serverUrl: string; serverProtocol: 'websocket' | 'http'; serverHeaders?: Record<string, string> }> {
    const allTools: Array<MCPTool & { serverId: string; serverName: string; serverUrl: string; serverProtocol: 'websocket' | 'http'; serverHeaders?: Record<string, string> }> = []
    
    console.log('MCP Client: getAllTools - Total servers:', this.servers.size)
    this.servers.forEach((server, serverId) => {
      console.log(`MCP Client: Server ${serverId} - Connected: ${server.isConnected}, Tools: ${server.tools?.length || 0}`)
      if (server.isConnected && server.tools) {
        server.tools.forEach(tool => {
          allTools.push({
            ...tool,
            serverId: server.id,
            serverName: server.name,
            serverUrl: server.url,
            serverProtocol: server.protocol,
            serverHeaders: server.headers
          })
        })
      }
    })
    
    console.log('MCP Client: getAllTools - Total tools found:', allTools.length)
    return allTools
  }

  /**
   * Find tool by name across all servers
   */
  public findTool(toolName: string): Array<{ tool: MCPTool; serverId: string; serverName: string }> {
    const matches: Array<{ tool: MCPTool; serverId: string; serverName: string }> = []
    
    this.servers.forEach((server) => {
      if (server.isConnected && server.tools) {
        const tool = server.tools.find(t => t.name === toolName)
        if (tool) {
          matches.push({
            tool,
            serverId: server.id,
            serverName: server.name
          })
        }
      }
    })
    
    return matches
  }

  /**
   * Disconnect all servers and cleanup
   */
  public async disconnect(): Promise<void> {
    const disconnectPromises = Array.from(this.servers.keys()).map(serverId =>
      this.disconnectFromServer(serverId)
    )
    
    await Promise.all(disconnectPromises)
    
    // Clear pending requests
    this.pendingRequests.forEach(({ timeout, reject }) => {
      clearTimeout(timeout)
      reject(new MCPError('Client disconnected'))
    })
    this.pendingRequests.clear()
  }
}

// Export singleton instance with global storage to ensure single instance
declare global {
  var __mcpClient: MCPClientService | undefined
}

// Use global storage to ensure true singleton behavior across dynamic imports
if (!global.__mcpClient) {
  global.__mcpClient = new MCPClientService()
}

export const mcpClient = global.__mcpClient

// Helper function to add test servers for development
export const addTestMCPServers = async () => {
  console.log('Adding test MCP servers...')
  
  try {
    // Add a test echo server
    await mcpClient.addServer({
      name: 'Test Echo Server',
      url: 'ws://localhost:3001',
      protocol: 'websocket'
    })
    
    // Add a test file server
    await mcpClient.addServer({
      name: 'Test File Server', 
      url: 'ws://localhost:3002',
      protocol: 'websocket'
    })
    
    console.log('Test servers added successfully')
  } catch (error) {
    console.error('Failed to add test servers:', error)
  }
}
