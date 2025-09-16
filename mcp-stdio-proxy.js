#!/usr/bin/env node

/**
 * MCP STDIO to WebSocket Proxy
 * 
 * This proxy allows browser-based MCP clients to connect to STDIO-based MCP servers
 * by spawning the STDIO process and bridging it to WebSocket connections.
 */

const { spawn } = require('child_process');
const http = require('http');
const crypto = require('crypto');

// WebSocket handshake function
function acceptWebSocket(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  const acceptKey = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '', ''
  ].join('\r\n');

  socket.write(responseHeaders);
  return socket;
}

// WebSocket frame parsing
function parseWebSocketFrame(buffer) {
  if (buffer.length < 2) return null;
  
  const firstByte = buffer[0];
  const secondByte = buffer[1];
  
  const fin = (firstByte & 0x80) === 0x80;
  const opcode = firstByte & 0x0f;
  const masked = (secondByte & 0x80) === 0x80;
  let payloadLength = secondByte & 0x7f;
  
  let offset = 2;
  
  if (payloadLength === 126) {
    payloadLength = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (payloadLength === 127) {
    payloadLength = buffer.readBigUInt64BE(offset);
    offset += 8;
  }
  
  let maskKey = null;
  if (masked) {
    maskKey = buffer.slice(offset, offset + 4);
    offset += 4;
  }
  
  if (buffer.length < offset + payloadLength) return null;
  
  let payload = buffer.slice(offset, offset + Number(payloadLength));
  
  if (masked && maskKey) {
    for (let i = 0; i < payload.length; i++) {
      payload[i] ^= maskKey[i % 4];
    }
  }
  
  return {
    fin,
    opcode,
    payload: payload.toString('utf8')
  };
}

// WebSocket frame creation
function createWebSocketFrame(data) {
  const payload = Buffer.from(data, 'utf8');
  const payloadLength = payload.length;
  
  let frame;
  if (payloadLength < 126) {
    frame = Buffer.allocUnsafe(2 + payloadLength);
    frame[0] = 0x81; // FIN + text frame
    frame[1] = payloadLength;
    payload.copy(frame, 2);
  } else if (payloadLength < 65536) {
    frame = Buffer.allocUnsafe(4 + payloadLength);
    frame[0] = 0x81;
    frame[1] = 126;
    frame.writeUInt16BE(payloadLength, 2);
    payload.copy(frame, 4);
  } else {
    frame = Buffer.allocUnsafe(10 + payloadLength);
    frame[0] = 0x81;
    frame[1] = 127;
    frame.writeBigUInt64BE(BigInt(payloadLength), 2);
    payload.copy(frame, 10);
  }
  
  return frame;
}

// Parse command line arguments
const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('Usage: node mcp-stdio-proxy.js <port> <command> [args...]');
  console.error('Example: node mcp-stdio-proxy.js 3003 mcp-server-filesystem /Users/username/Documents');
  process.exit(1);
}

const port = parseInt(args[0]);
const command = args[1];
const commandArgs = args.slice(2);

console.log(`Starting MCP STDIO Proxy on port ${port}`);
console.log(`Command: ${command} ${commandArgs.join(' ')}`);

const server = http.createServer();

server.on('upgrade', (req, socket, head) => {
  const ws = acceptWebSocket(req, socket, head);
  console.log('WebSocket client connected');
  
  // Spawn the STDIO MCP server process
  const mcpProcess = spawn(command, commandArgs, {
    stdio: ['pipe', 'pipe', 'pipe']
  });
  
  console.log(`Spawned MCP process: ${command} (PID: ${mcpProcess.pid})`);
  
  let wsBuffer = Buffer.alloc(0);
  
  // Handle WebSocket messages from client -> forward to STDIO process
  ws.on('data', (chunk) => {
    wsBuffer = Buffer.concat([wsBuffer, chunk]);
    
    while (wsBuffer.length > 0) {
      const frame = parseWebSocketFrame(wsBuffer);
      if (!frame) break;
      
      // Calculate frame size to remove from buffer
      let frameSize = 2;
      const secondByte = wsBuffer[1];
      let payloadLength = secondByte & 0x7f;
      
      if (payloadLength === 126) {
        frameSize += 2;
        payloadLength = wsBuffer.readUInt16BE(2);
      } else if (payloadLength === 127) {
        frameSize += 8;
        payloadLength = Number(wsBuffer.readBigUInt64BE(2));
      }
      
      if ((secondByte & 0x80) === 0x80) {
        frameSize += 4; // mask key
      }
      
      frameSize += payloadLength;
      wsBuffer = wsBuffer.slice(frameSize);
      
      if (frame.opcode === 1) { // Text frame
        console.log('WebSocket -> STDIO:', frame.payload);
        // Forward to STDIO process
        mcpProcess.stdin.write(frame.payload + '\n');
      }
    }
  });
  
  // Handle STDIO process output -> forward to WebSocket client
  let stdoutBuffer = '';
  mcpProcess.stdout.on('data', (data) => {
    stdoutBuffer += data.toString();
    
    // Process complete JSON messages (one per line)
    const lines = stdoutBuffer.split('\n');
    stdoutBuffer = lines.pop() || ''; // Keep incomplete line in buffer
    
    lines.forEach(line => {
      if (line.trim()) {
        console.log('STDIO -> WebSocket:', line);
        const frame = createWebSocketFrame(line);
        ws.write(frame);
      }
    });
  });
  
  // Handle process errors
  mcpProcess.stderr.on('data', (data) => {
    console.error('MCP Process stderr:', data.toString());
  });
  
  mcpProcess.on('error', (error) => {
    console.error('MCP Process error:', error);
    ws.end();
  });
  
  mcpProcess.on('exit', (code, signal) => {
    console.log(`MCP Process exited with code ${code}, signal ${signal}`);
    ws.end();
  });
  
  // Handle WebSocket close -> kill STDIO process
  ws.on('close', () => {
    console.log('WebSocket client disconnected');
    if (mcpProcess && !mcpProcess.killed) {
      mcpProcess.kill();
    }
  });
  
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    if (mcpProcess && !mcpProcess.killed) {
      mcpProcess.kill();
    }
  });
});

server.listen(port, () => {
  console.log(`MCP STDIO Proxy running on ws://localhost:${port}`);
  console.log(`Proxying to: ${command} ${commandArgs.join(' ')}`);
  console.log('Ready for WebSocket connections!');
});

// Handle process termination
process.on('SIGINT', () => {
  console.log('\nShutting down proxy...');
  server.close();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\nShutting down proxy...');
  server.close();
  process.exit(0);
});
