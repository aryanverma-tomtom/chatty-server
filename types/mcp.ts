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
 * Model Context Protocol (MCP) Types and Interfaces
 * 
 * This file defines the types and interfaces for MCP client functionality,
 * following the MCP specification for JSON-RPC 2.0 communication.
 */

// MCP Server Configuration
export interface MCPServerConfig {
  id: string
  name: string
  url: string
  protocol: 'websocket' | 'http' | 'stdio'
  apiKey?: string
  headers?: Record<string, string>
  isConnected: boolean
  lastConnected?: Date
  tools?: MCPTool[]
  resources?: MCPResource[]
}

// MCP Tool Definition
export interface MCPTool {
  name: string
  description?: string
  inputSchema: {
    type: string
    properties?: Record<string, any>
    required?: string[]
  }
}

// MCP Resource Definition
export interface MCPResource {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

// JSON-RPC 2.0 Base Types
export interface JSONRPCRequest {
  jsonrpc: '2.0'
  id: string | number
  method: string
  params?: any
}

export interface JSONRPCResponse {
  jsonrpc: '2.0'
  id: string | number
  result?: any
  error?: JSONRPCError
}

export interface JSONRPCError {
  code: number
  message: string
  data?: any
}

// MCP-specific JSON-RPC Methods
export interface MCPInitializeRequest extends JSONRPCRequest {
  method: 'initialize'
  params: {
    protocolVersion: string
    capabilities: MCPClientCapabilities
    clientInfo: {
      name: string
      version: string
    }
  }
}

export interface MCPClientCapabilities {
  experimental?: Record<string, any>
  sampling?: {}
}

export interface MCPInitializeResponse extends JSONRPCResponse {
  result: {
    protocolVersion: string
    capabilities: MCPServerCapabilities
    serverInfo: {
      name: string
      version: string
    }
  }
}

export interface MCPServerCapabilities {
  experimental?: Record<string, any>
  logging?: {}
  prompts?: {
    listChanged?: boolean
  }
  resources?: {
    subscribe?: boolean
    listChanged?: boolean
  }
  tools?: {
    listChanged?: boolean
  }
}

// Tool-related requests
export interface MCPListToolsRequest extends JSONRPCRequest {
  method: 'tools/list'
  params?: {
    cursor?: string
  }
}

export interface MCPListToolsResponse extends JSONRPCResponse {
  result: {
    tools: MCPTool[]
    nextCursor?: string
  }
}

export interface MCPCallToolRequest extends JSONRPCRequest {
  method: 'tools/call'
  params: {
    name: string
    arguments?: Record<string, any>
  }
}

export interface MCPCallToolResponse extends JSONRPCResponse {
  result: {
    content: MCPToolResult[]
    isError?: boolean
  }
}

export interface MCPToolResult {
  type: 'text' | 'image' | 'resource'
  text?: string
  data?: string
  mimeType?: string
}

// Resource-related requests
export interface MCPListResourcesRequest extends JSONRPCRequest {
  method: 'resources/list'
  params?: {
    cursor?: string
  }
}

export interface MCPListResourcesResponse extends JSONRPCResponse {
  result: {
    resources: MCPResource[]
    nextCursor?: string
  }
}

export interface MCPReadResourceRequest extends JSONRPCRequest {
  method: 'resources/read'
  params: {
    uri: string
  }
}

export interface MCPReadResourceResponse extends JSONRPCResponse {
  result: {
    contents: MCPResourceContent[]
  }
}

export interface MCPResourceContent {
  uri: string
  mimeType?: string
  text?: string
  blob?: string
}

// Connection status and events
export type MCPConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface MCPConnectionEvent {
  serverId: string
  status: MCPConnectionStatus
  error?: string
  timestamp: Date
}

// MCP Client Configuration
export interface MCPClientConfig {
  servers: MCPServerConfig[]
  defaultTimeout: number
  retryAttempts: number
  retryDelay: number
}

// Chat integration types
export interface MCPChatBody {
  message: string
  serverId?: string
  toolName?: string
  toolArguments?: Record<string, any>
}

export interface MCPChatResponse {
  content: string
  toolResults?: MCPToolResult[]
  usedTools?: string[]
  serverId?: string
}

// Error types
export class MCPError extends Error {
  constructor(
    message: string,
    public code?: number,
    public serverId?: string,
    public method?: string
  ) {
    super(message)
    this.name = 'MCPError'
  }
}

export class MCPConnectionError extends MCPError {
  constructor(message: string, serverId: string) {
    super(message, -1, serverId)
    this.name = 'MCPConnectionError'
  }
}

export class MCPTimeoutError extends MCPError {
  constructor(message: string, serverId: string, method: string) {
    super(message, -2, serverId, method)
    this.name = 'MCPTimeoutError'
  }
}
