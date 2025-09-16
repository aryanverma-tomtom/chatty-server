const http = require('http');
const crypto = require('crypto');

// Simple WebSocket implementation with proper frame parsing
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

const server = http.createServer();

server.on('upgrade', (req, socket, head) => {
  const ws = acceptWebSocket(req, socket, head);
  
  console.log('MCP Client connected');
  
  let buffer = Buffer.alloc(0);
  
  ws.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    
    while (buffer.length > 0) {
      const frame = parseWebSocketFrame(buffer);
      if (!frame) break;
      
      // Calculate frame size to remove from buffer
      let frameSize = 2;
      const secondByte = buffer[1];
      let payloadLength = secondByte & 0x7f;
      
      if (payloadLength === 126) {
        frameSize += 2;
        payloadLength = buffer.readUInt16BE(2);
      } else if (payloadLength === 127) {
        frameSize += 8;
        payloadLength = Number(buffer.readBigUInt64BE(2));
      }
      
      if ((secondByte & 0x80) === 0x80) {
        frameSize += 4; // mask key
      }
      
      frameSize += payloadLength;
      buffer = buffer.slice(frameSize);
      
      if (frame.opcode === 1) { // Text frame
        try {
          const request = JSON.parse(frame.payload);
          console.log('Received:', request.method);
          
          let response;
          
          if (request.method === 'initialize') {
            response = {
              jsonrpc: '2.0',
              id: request.id,
              result: {
                protocolVersion: '2024-11-05',
                capabilities: { tools: {} },
                serverInfo: { name: 'Simple Test Server', version: '1.0.0' }
              }
            };
          }
          else if (request.method === 'tools/list') {
            response = {
              jsonrpc: '2.0',
              id: request.id,
              result: {
                tools: [{
                  name: 'echo',
                  description: 'Echo back your message',
                  inputSchema: {
                    type: 'object',
                    properties: { 
                      message: { type: 'string', description: 'Message to echo' }
                    },
                    required: ['message']
                  }
                }, {
                  name: 'timestamp',
                  description: 'Get current timestamp',
                  inputSchema: {
                    type: 'object',
                    properties: {}
                  }
                }]
              }
            };
          }
          else if (request.method === 'tools/call') {
            const { name, arguments: args } = request.params;
            
            let result;
            if (name === 'echo') {
              // Extract the actual message to echo from various possible parameter names
              let messageToEcho = args?.message || args?.query || args?.input || args?.text || 'No message provided';
              
              // If the message starts with "echo ", extract just the part after it
              if (typeof messageToEcho === 'string' && messageToEcho.toLowerCase().startsWith('echo ')) {
                messageToEcho = messageToEcho.substring(5); // Remove "echo " prefix
              }
              
              result = {
                content: [{ type: 'text', text: `Echo: ${messageToEcho}` }]
              };
            } else if (name === 'timestamp') {
              result = {
                content: [{ type: 'text', text: `Current timestamp: ${new Date().toISOString()}` }]
              };
            } else {
              result = {
                content: [{ type: 'text', text: `Unknown tool: ${name}` }],
                isError: true
              };
            }
            
            response = {
              jsonrpc: '2.0',
              id: request.id,
              result
            };
          }
          else {
            response = {
              jsonrpc: '2.0',
              id: request.id,
              error: {
                code: -32601,
                message: `Method not found: ${request.method}`
              }
            };
          }
          
          const responseFrame = createWebSocketFrame(JSON.stringify(response));
          ws.write(responseFrame);
          
        } catch (error) {
          console.error('Error processing message:', error);
          const errorResponse = {
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32603,
              message: 'Internal error',
              data: error.message
            }
          };
          const errorFrame = createWebSocketFrame(JSON.stringify(errorResponse));
          ws.write(errorFrame);
        }
      }
    }
  });
  
  ws.on('close', () => {
    console.log('Client disconnected');
  });
  
  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

server.listen(3001, () => {
  console.log('Fixed Simple MCP Server running on ws://localhost:3001');
  console.log('No authentication required!');
  console.log('Available tools: echo, timestamp');
});
