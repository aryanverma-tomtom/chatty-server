# MCP (Model Context Protocol) Client Integration

This document describes the MCP client implementation in Chatty, which allows users to connect to external MCP servers and use their tools and resources.

## Overview

The MCP integration consists of several key components:

### Core Components

1. **Types & Interfaces** (`types/mcp.ts`)
   - MCP server configuration types
   - JSON-RPC 2.0 protocol types
   - Tool and resource definitions
   - Error handling types

2. **MCP Client Service** (`services/mcpClientService.ts`)
   - Core client functionality for connecting to MCP servers
   - WebSocket and HTTP transport support
   - Tool discovery and execution
   - Connection management

3. **API Endpoint** (`pages/api/mcp.api.ts`)
   - Next.js API route for handling MCP requests
   - Integration with chat system
   - Tool execution and result formatting

4. **UI Components** (`components/MCP/`)
   - Server management interface
   - Add/remove server modals
   - Connection status indicators

## Features

### Supported Protocols
- **WebSocket**: Real-time bidirectional communication
- **HTTP**: Request-response based communication
- **STDIO**: Command-line tool integration (planned)

### Server Management
- Add/remove MCP servers dynamically
- Connection status monitoring
- Tool and resource discovery
- Configuration persistence

### Tool Integration
- Automatic tool discovery from connected servers
- Intent-based tool selection
- Tool execution with parameter mapping
- Result formatting and display

### Chat Integration
- MCP Client plugin in plugin selector
- Automatic tool invocation based on user intent
- Tool results integrated into conversation
- Fallback to regular chat when no tools match

## Usage

### 1. Adding MCP Servers

Users can add MCP servers through the settings interface:

1. Click on "MCP Servers" in the chat sidebar settings
2. Click "Add MCP Server"
3. Fill in server details:
   - Name: Descriptive name for the server
   - Protocol: WebSocket, HTTP, or STDIO
   - URL: Server endpoint URL
   - API Key: Optional authentication key
   - Custom Headers: Optional HTTP headers

### 2. Using MCP Tools

Once servers are connected, users can:

1. Select "MCP Client" from the plugin dropdown
2. Ask questions that would benefit from external tools
3. Tools are automatically detected and executed based on intent
4. Results are displayed in the chat

### 3. Example Interactions

```
User: "Read the contents of my README.md file"
→ System detects file-related intent
→ Executes file reading tool
→ Returns file contents

User: "Search for recent commits in my repository"  
→ System detects search/git intent
→ Executes git tool
→ Returns commit history

User: "Query the user database for active users"
→ System detects database intent  
→ Executes database query tool
→ Returns query results
```

## Implementation Details

### Connection Flow

1. User adds server configuration
2. Client attempts connection using specified protocol
3. Handshake with `initialize` request
4. Server capabilities discovery (`tools/list`, `resources/list`)
5. Tools and resources cached for quick access
6. Connection status monitored with automatic reconnection

### Tool Execution Flow

1. User sends message through chat
2. Message analyzed for tool intent
3. Matching tool identified from available servers
4. Tool called with extracted parameters
5. Results formatted and returned to chat
6. Optional LLM processing for natural language response

### Error Handling

- Connection errors with retry logic
- Tool execution timeouts
- Graceful degradation when servers unavailable
- User-friendly error messages

## Configuration

### Server Configuration Format

```json
{
  "id": "unique-server-id",
  "name": "My MCP Server",
  "url": "ws://localhost:3001/mcp",
  "protocol": "websocket",
  "apiKey": "optional-api-key",
  "headers": {
    "Authorization": "Bearer token",
    "Custom-Header": "value"
  },
  "isConnected": false,
  "lastConnected": "2024-01-01T00:00:00Z",
  "tools": [...],
  "resources": [...]
}
```

### Environment Variables

No additional environment variables are required. All configuration is managed through the UI and stored in browser localStorage.

## Development

### Adding New Transport Protocols

To add support for new transport protocols:

1. Extend the `MCPServerConfig.protocol` type
2. Add connection logic in `MCPClientService.connectToServer()`
3. Implement message sending in `sendRequest()`
4. Update UI to support new protocol options

### Extending Tool Intent Recognition

The current intent recognition is basic. To improve:

1. Enhance `parseToolIntent()` in `mcp.api.ts`
2. Add more sophisticated NLP or pattern matching
3. Consider using embeddings for semantic matching
4. Add user customization for tool preferences

### Testing

Basic integration testing can be done with a simple MCP server:

```javascript
// Simple WebSocket MCP server for testing
const WebSocket = require('ws');
const server = new WebSocket.Server({ port: 3001 });

server.on('connection', (ws) => {
  ws.on('message', (message) => {
    const request = JSON.parse(message);
    
    if (request.method === 'initialize') {
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'Test Server', version: '1.0.0' }
        }
      }));
    }
    
    if (request.method === 'tools/list') {
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          tools: [{
            name: 'echo',
            description: 'Echo back the input',
            inputSchema: {
              type: 'object',
              properties: {
                message: { type: 'string' }
              }
            }
          }]
        }
      }));
    }
    
    if (request.method === 'tools/call') {
      ws.send(JSON.stringify({
        jsonrpc: '2.0',
        id: request.id,
        result: {
          content: [{
            type: 'text',
            text: `Echo: ${request.params.arguments?.message || 'No message'}`
          }]
        }
      }));
    }
  });
});
```

## Security Considerations

- Server URLs are validated before connection attempts
- API keys are stored securely in browser localStorage
- No server credentials are transmitted to backend
- Tool execution is sandboxed through MCP protocol
- Connection timeouts prevent hanging requests

## Troubleshooting

### Common Issues

1. **Connection Failed**
   - Verify server URL and protocol
   - Check if server is running and accessible
   - Ensure firewall allows connections

2. **Tools Not Appearing**
   - Verify server connection is established
   - Check server implements `tools/list` method
   - Review server logs for errors

3. **Tool Execution Fails**
   - Check tool parameter requirements
   - Verify server implements `tools/call` method
   - Review error messages in browser console

### Debug Mode

Enable debug logging by setting:
```javascript
localStorage.setItem('mcp-debug', 'true');
```

This will log detailed MCP communication to browser console.

## Future Enhancements

- [ ] STDIO protocol support
- [ ] Resource browsing and management UI
- [ ] Tool parameter customization interface
- [ ] Batch tool execution
- [ ] Tool result caching
- [ ] Server health monitoring dashboard
- [ ] Import/export server configurations
- [ ] Tool usage analytics
- [ ] Custom tool intent patterns
- [ ] Server discovery via mDNS/Bonjour
