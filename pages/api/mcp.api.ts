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
 * MCP API Endpoint
 * 
 * This API endpoint handles requests to interact with Model Context Protocol (MCP) servers.
 * It processes user messages, determines appropriate tools to use, executes them via MCP,
 * and returns formatted responses.
 */

import { NextRequest } from 'next/server'
import { ChatCompletionStream } from '@/utils/server/openAiClient'
import { Message } from '@/types/chat'
import { MCPChatBody, MCPChatResponse, MCPError, MCPToolResult } from '@/types/mcp'
// Dynamic import to ensure same instance as used in Chat component
import { 
  OPENAI_API_MAX_TOKENS, 
  OPENAI_DEFAULT_SYSTEM_PROMPT, 
  OPENAI_DEFAULT_TEMPERATURE 
} from '@/utils/app/const'

interface MCPToolInfo {
  name: string;
  description: string;
  serverId: string;
  serverName?: string;
  inputSchema?: any;
  serverUrl: string;
  serverProtocol: 'websocket' | 'http';
  serverHeaders?: Record<string, string>;
}


export const config = {
  runtime: 'edge'
}

/**
 * MCP-specific system prompt that includes available tools context
 */
const getMCPSystemPrompt = (availableTools: Array<{ name: string; description: string; serverId: string; serverName?: string; inputSchema?: any }>): string => {
  if (availableTools.length === 0) {
    return `You are Chatty, an AI assistant. No MCP tools are currently available.`
  }

  const toolsContext = availableTools.map(tool => {
    const params = tool.inputSchema?.properties 
      ? Object.keys(tool.inputSchema.properties).join(', ')
      : 'No parameters'
    return `
Tool: ${tool.name}
Server: ${tool.serverId}
Description: ${tool.description || 'No description'}
Parameters: ${params}`
  }).join('\n')

  return `You are Chatty, an AI assistant with access to external tools via Model Context Protocol (MCP). 
    
AVAILABLE TOOLS:${toolsContext}

🚨 CRITICAL INSTRUCTIONS - MUST FOLLOW 🚨:
- ALWAYS use tools to perform actions when asked. DO NOT just explain what you *would* do.
- For multi-step tasks, you MUST perform ALL actions by issuing multiple tool calls in the same response.
- If a user request is a direct command, respond ONLY with the required tool calls. Do not add conversational text.
- Generate any necessary content first, then IMMEDIATELY call the required tools.
- Each tool call must be on its own line.

- To call a tool, use EXACTLY: **CALL_TOOL:** toolName|serverId|{"param":"value"}

EXAMPLES:
- User: "create a directory called hello"
  - YOU MUST RESPOND: **CALL_TOOL:** create_directory|mcp-server-123|{"path":"hello"}

- User: "write a poem about dogs in a file called dogs.txt"
  - YOU MUST RESPOND: Here is a short poem about dogs:
    A loyal friend, with fur so soft,
    A happy bark, a playful romp.
    **CALL_TOOL:** write_file|mcp-server-123|{"path":"dogs.txt","content":"A loyal friend, with fur so soft,\\nA happy bark, a playful romp."}

- User: "Create a file 'alpha.txt' with the alphabet, then create a directory 'beta'."
  - YOU MUST RESPOND:
**CALL_TOOL:** write_file|mcp-server-123|{"path":"alpha.txt","content":"abcdefghijklmnopqrstuvwxyz"}
**CALL_TOOL:** create_directory|mcp-server-123|{"path":"beta"}
    
🔥 MANDATORY: If a user request requires multiple actions, issue all necessary tool calls in a single response. Do not stop after one tool call.`
}

/**
 * Parse LLM response to detect tool calls
 */
const parseToolCalls = (response: string): Array<{ toolName: string; serverId: string; arguments: Record<string, any> }> => {
  const toolCalls: Array<{ toolName: string; serverId: string; arguments: Record<string, any> }> = []
  
  // Look for the tool call pattern: **CALL_TOOL:** toolName|serverId|{"param":"value"}
  const toolCallRegex = /\*\*CALL_TOOL:\*\*\s*([^|]+)\|([^|]+)\|(\{.*?\})/g
  let match
  
  console.log('Parsing tool calls from response:', response)
  
  while ((match = toolCallRegex.exec(response)) !== null) {
    const [fullMatch, toolName, serverId, argsJson] = match
    console.log('Found tool call match:', fullMatch)
    try {
      const args = JSON.parse(argsJson.trim())
      toolCalls.push({
        toolName: toolName.trim(),
        serverId: serverId.trim(),
        arguments: args
      })
      console.log('Parsed tool call:', { toolName: toolName.trim(), serverId: serverId.trim(), args })
    } catch (error) {
      console.error('Failed to parse tool arguments:', argsJson, error)
    }
  }
  
  console.log('Total tool calls found:', toolCalls.length)
  return toolCalls
}

/**
 * Execute MCP tool with provided arguments
 */
const executeMCPTool = async (
  toolName: string,
  serverId: string, // This is the ID from the frontend instance
  args: Record<string, any>,
  availableTools: MCPToolInfo[]
): Promise<MCPToolResult[]> => {
  try {
    // Find the server details from the list passed from the frontend.
    // Any tool on a given server will have the same server details.
    const serverInfo = availableTools.find(t => t.serverId === serverId);
    
    if (!serverInfo) {
        throw new Error(`Server with ID ${serverId} not found in available tools.`);
    }

    // Create a temporary client for this request.
    // Important: import the class, not the singleton instance.
    const { MCPClientService } = await import('@/services/mcpClientService');
    const tempClient = new MCPClientService({ servers: [] }); // No initial servers

    // Add *and connect* to the server
    const newServerId = await tempClient.addServer({
        name: serverInfo.serverName || 'temp-server',
        url: serverInfo.serverUrl,
        protocol: serverInfo.serverProtocol as 'websocket' | 'http',
        headers: serverInfo.serverHeaders
    });

    // Now call the tool using the NEW serverId that our temp client knows about.
    const result = await tempClient.callTool(newServerId, toolName, args);
    await tempClient.disconnect(); // Clean up connections
    return result;

  } catch (error) {
    console.error('Error executing MCP tool:', error);
    throw error;
  }
}

/**
 * Format tool results for display
 */
const formatToolResults = (results: MCPToolResult[]): string => {
  if (!results || results.length === 0) {
    return 'No results returned from the tool.'
  }
  
  return results.map(result => {
    switch (result.type) {
      case 'text':
        return result.text || ''
      case 'image':
        return result.data ? `[Image: ${result.mimeType || 'unknown type'}]` : '[Image]'
      case 'resource':
        return result.text || `[Resource: ${result.mimeType || 'unknown type'}]`
      default:
        return '[Unknown result type]'
    }
  }).join('\n\n')
}

/**
 * Main API handler
 */
const handler = async (req: NextRequest): Promise<Response> => {
  try {
    const body = await req.json() as MCPChatBody & {
      messages: Message[]
      apiKey: string
      modelId: string
      prompt?: string
      temperature?: number
      outputTokenLimit?: number
      reasoningEffort?: string
      availableTools?: MCPToolInfo[]
    }
    
    const { 
      messages, 
      apiKey, 
      modelId, 
      prompt, 
      temperature, 
      outputTokenLimit,
      reasoningEffort,
      availableTools = []
    } = body
    
    console.log('MCP API: Available tools:', availableTools.length)
    console.log('MCP API: Tools details:', availableTools.map(t => ({ name: t.name, description: t.description, serverId: t.serverId })))
    
    // Step 1: Prepare system prompt with available tools - ALWAYS use MCP prompt
    const systemPrompt = getMCPSystemPrompt(availableTools)
    console.log('MCP API: System prompt:', systemPrompt.substring(0, 500) + '...')
    
    // Step 2: Get initial LLM response
    const maxReplyTokens = outputTokenLimit || OPENAI_API_MAX_TOKENS
    const temperatureToUse = temperature || OPENAI_DEFAULT_TEMPERATURE
    
    const initialResponse = await ChatCompletionStream(
      modelId,
      systemPrompt,
      temperatureToUse,
      maxReplyTokens,
      apiKey,
      messages,
      false,
      reasoningEffort || ''
    )
    
    // Step 3: Collect the full response to check for tool calls
    const reader = initialResponse.body?.getReader()
    if (!reader) {
      throw new Error('Failed to read LLM response')
    }
    
    const decoder = new TextDecoder()
    let fullResponse = ''
    let done = false
    
    while (!done) {
      const { value, done: readerDone } = await reader.read()
      done = readerDone
      if (value) {
        fullResponse += decoder.decode(value, { stream: true })
      }
    }
    
    console.log('LLM Response:', fullResponse.substring(0, 200) + '...')
    
    // Step 4: Parse for tool calls
    const toolCalls = parseToolCalls(fullResponse)
    console.log('Detected tool calls:', toolCalls)
    
    // Step 4.5: Fallback detection if no tool calls found but request seems like it needs tools
    if (toolCalls.length === 0 && availableTools.length > 0) {
      const userMessage = messages[messages.length - 1]?.content || ''
      const lowerMessage = typeof userMessage === 'string' ? userMessage.toLowerCase() : ''
      
      const createDirTool = availableTools.find(t => t.name.toLowerCase() === 'create_directory')
      const writeFileTool = availableTools.find(t => t.name.toLowerCase() === 'write_file')

      // Check if this looks like a command that should use tools
      if (createDirTool && (lowerMessage.includes('create') || lowerMessage.includes('make')) && lowerMessage.includes('directory')) {
        console.log('Fallback: detected directory creation request')
        const directoryName = lowerMessage.match(/directory.*?called.*?['"`]?([^'"`\s]+)['"`]?/)?.[1] ||
                              lowerMessage.match(/called.*?['"`]?([^'"`\s]+)['"`]?/)?.[1] ||
                              lowerMessage.match(/make.*?directory.*?['"`]?([^'"`\s]+)['"`]?/)?.[1] ||
                              'new_directory'
        
        toolCalls.push({
          toolName: createDirTool.name,
          serverId: createDirTool.serverId,
          arguments: { path: directoryName }
        })
        console.log('Added fallback tool call:', toolCalls[toolCalls.length - 1])
      } 
      // Fallback for writing files
      else if (writeFileTool && (lowerMessage.includes('write') || lowerMessage.includes('create') || lowerMessage.includes('put')) && (lowerMessage.includes('file') || lowerMessage.includes('.txt'))) {
        console.log('Fallback: detected file writing request')
        
        // Try to extract filename
        const fileNameMatch = lowerMessage.match(/(?:file|filename|named|called)\s*['"`]?(\w+\.\w+)['"`]?/);
        const fileName = fileNameMatch ? fileNameMatch[1] : 'new_file.txt';

        // Use the LLM's response as the content for the file.
        // This is a good heuristic because if the user asks to write something,
        // the LLM's response is often the content it generated.
        const content = fullResponse.replace(/\*\*CALL_TOOL:\*\*.*/g, '').trim()

        if (content) {
          toolCalls.push({
            toolName: writeFileTool.name,
            serverId: writeFileTool.serverId,
            arguments: { path: fileName, content: content }
          })
          console.log('Added fallback tool call for write_file:', toolCalls[toolCalls.length - 1])
        }
      }
    }
    
    // Step 5: Execute tools if needed
    if (toolCalls.length > 0) {
      const toolResults: Array<{ toolName: string; result: MCPToolResult[] }> = []
      
      for (const toolCall of toolCalls) {
        try {
          console.log(`Executing tool: ${toolCall.toolName} with args:`, toolCall.arguments)
          const result = await executeMCPTool(toolCall.toolName, toolCall.serverId, toolCall.arguments, availableTools)
          toolResults.push({ toolName: toolCall.toolName, result })
        } catch (error) {
          console.error(`Tool execution failed for ${toolCall.toolName}:`, error)
          toolResults.push({ 
            toolName: toolCall.toolName, 
            result: [{ 
              type: 'text', 
              text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}` 
            }] 
          })
        }
      }
      
      // Step 6: Send tool results back to LLM for final response
      const toolResultsMessage: Message = {
        role: 'system',
        content: `TOOL RESULTS:\n\n${toolResults.map(tr => 
          `**${tr.toolName}:**\n${formatToolResults(tr.result)}`
        ).join('\n\n')}\n\nPlease incorporate these tool results into your response and remove the tool call commands.`
      }
      
      const assistantMessage: Message = { role: 'assistant', content: fullResponse }
      const finalMessages = [...messages, assistantMessage, toolResultsMessage]
      
      return await ChatCompletionStream(
        modelId,
        systemPrompt,
        temperatureToUse,
        maxReplyTokens,
        apiKey,
        finalMessages,
        false,
        reasoningEffort || ''
      )
    }
    
    // Step 7: If no tools were called, return the original response as stream
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          // Split the content into chunks to simulate streaming
        const chunks = fullResponse.split(' ')
          let index = 0
          
          const sendChunk = () => {
            if (index < chunks.length) {
              const chunk = (index === 0 ? '' : ' ') + chunks[index]
              controller.enqueue(encoder.encode(chunk))
              index++
              setTimeout(sendChunk, 10) // Small delay between chunks
            } else {
              controller.close()
            }
          }
          
          sendChunk()
        }
      })
      
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        }
      })
    
  } catch (error) {
    console.error('MCP API error:', error)
    return new Response(JSON.stringify({ 
      error: 'Internal server error',
      details: error instanceof Error ? error.message : 'Unknown error'
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    })
  }
}

export default handler
