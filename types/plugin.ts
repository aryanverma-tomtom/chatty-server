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
import {KeyValuePair} from "./data"

export interface Plugin {
  id: PluginID
  name: PluginName
  requiredKeys: KeyValuePair[]
}

export interface PluginKey {
  pluginId: PluginID
  requiredKeys: KeyValuePair[]
}

export enum PluginID {
  GOOGLE_SEARCH = "google-search",
  AI_TELEMETRY_ASSISTANT = "ai-telemetry-assistant",
  MCP_CLIENT = "mcp-client"
}

export enum PluginName {
  GOOGLE_SEARCH = "Google Search",
  AI_TELEMETRY_ASSISTANT = "AI Telemetry Assistant",
  MCP_CLIENT = "MCP Client"
}

export const Plugins: Record<PluginID, Plugin> = {
  [PluginID.GOOGLE_SEARCH]: {
    id: PluginID.GOOGLE_SEARCH,
    name: PluginName.GOOGLE_SEARCH,
    requiredKeys: [
      {
        key: "GOOGLE_API_KEY",
        value: ""
      },
      {
        key: "GOOGLE_CSE_ID",
        value: ""
      }
    ]
  },
  [PluginID.AI_TELEMETRY_ASSISTANT]: {
    id: PluginID.AI_TELEMETRY_ASSISTANT,
    name: PluginName.AI_TELEMETRY_ASSISTANT,
    requiredKeys: [
      {
        key: "DATABRICKS_JDBC_URL",
        value: ""
      },
      {
        key: "DATABRICKS_TOKEN_PASSPHRASE",
        value: ""
      }
    ]
  },
  [PluginID.MCP_CLIENT]: {
    id: PluginID.MCP_CLIENT,
    name: PluginName.MCP_CLIENT,
    requiredKeys: []
  }
}

export const PluginList = Object.values(Plugins)
