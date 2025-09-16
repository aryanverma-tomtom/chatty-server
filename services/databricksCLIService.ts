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
 * Databricks CLI Authentication Service
 * 
 * This service leverages the Databricks CLI's authentication mechanism.
 * The CLI handles the complex authentication flow and stores credentials
 * that we can reuse in our Node.js application.
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';

const execAsync = promisify(exec);

interface QueryResult {
  columns: string[]
  rows: any[][]
  rowCount: number
  executionTime: number
}

interface DatabricksProfile {
  host: string
  auth_type: string
  token?: string
}

export class DatabricksCLIService {
  private profileName: string
  private profile: DatabricksProfile | null = null

  constructor(profileName: string = 'tomtom-workspace') {
    this.profileName = profileName
  }

  /**
   * Load Databricks CLI profile configuration
   */
  private async loadProfile(): Promise<DatabricksProfile> {
    if (this.profile) {
      return this.profile
    }

    try {
      const configPath = path.join(os.homedir(), '.databrickscfg')
      const configContent = await fs.readFile(configPath, 'utf-8')
      
      // Parse the INI-style config file
      const lines = configContent.split('\n')
      let currentSection = ''
      const config: Record<string, Record<string, string>> = {}
      
      for (const line of lines) {
        const trimmed = line.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          currentSection = trimmed.slice(1, -1)
          config[currentSection] = {}
        } else if (trimmed.includes('=') && currentSection) {
          const [key, value] = trimmed.split('=', 2)
          config[currentSection][key.trim()] = value.trim()
        }
      }
      
      const profileConfig = config[this.profileName]
      if (!profileConfig) {
        throw new Error(`Profile '${this.profileName}' not found in ~/.databrickscfg`)
      }
      
      this.profile = {
        host: profileConfig.host,
        auth_type: profileConfig.auth_type,
        token: profileConfig.token
      }
      
      console.log(`✅ Loaded Databricks CLI profile: ${this.profileName}`)
      return this.profile
      
    } catch (error) {
      console.error('❌ Failed to load Databricks CLI profile:', error)
      throw new Error(`Failed to load Databricks CLI profile: ${error}`)
    }
  }

  /**
   * Execute Databricks CLI command and return the result
   */
  private async executeCLICommand(command: string): Promise<string> {
    try {
      console.log(`🔧 Executing CLI command: databricks ${command}`)
      const { stdout, stderr } = await execAsync(`databricks ${command}`)
      
      if (stderr && !stderr.includes('Warning')) {
        console.warn('⚠️ CLI command stderr:', stderr)
      }
      
      return stdout.trim()
      
    } catch (error: any) {
      console.error('❌ CLI command failed:', error)
      throw new Error(`Databricks CLI command failed: ${error.message}`)
    }
  }

  /**
   * Get available warehouses
   */
  async getWarehouses(): Promise<Array<{ id: string, name: string, state: string }>> {
    try {
      const output = await this.executeCLICommand(`warehouses list --profile ${this.profileName} --output json`)
      
      if (!output) {
        return []
      }
      
      // Parse the JSON output
      const warehouses = JSON.parse(output)
      
      if (Array.isArray(warehouses)) {
        return warehouses.map((w: any) => ({
          id: w.id,
          name: w.name,
          state: w.state
        }))
      }
      
      return []
      
    } catch (error) {
      console.error('❌ Failed to get warehouses:', error)
      return []
    }
  }

  /**
   * Execute SQL query using Databricks CLI
   */
  async executeQuery(query: string, warehouseId?: string): Promise<QueryResult> {
    const startTime = Date.now()
    
    try {
      console.log(`🔍 Executing query via CLI: ${query.substring(0, 100)}...`)
      
      // If no warehouse ID provided, try to get the first available one
      if (!warehouseId) {
        const warehouses = await this.getWarehouses()
        const runningWarehouse = warehouses.find(w => w.state === 'RUNNING')
        
        if (!runningWarehouse) {
          throw new Error('No running warehouses found. Please start a warehouse or specify a warehouse ID.')
        }
        
        warehouseId = runningWarehouse.id
        console.log(`🏭 Using warehouse: ${runningWarehouse.name} (${warehouseId})`)
      }
      
      // Create a temporary file with the SQL query
      const tempDir = os.tmpdir()
      const queryFile = path.join(tempDir, `databricks-query-${Date.now()}.sql`)
      await fs.writeFile(queryFile, query, 'utf-8')
      
      try {
        // Execute the query using CLI API call
        const apiCommand = `api post /api/2.0/sql/statements --profile ${this.profileName} --json '{"statement": ${JSON.stringify(query)}, "warehouse_id": "${warehouseId}", "wait_timeout": "30s"}'`
        
        const output = await this.executeCLICommand(apiCommand)
        
        // Parse the API response
        const response = JSON.parse(output)
        
        const executionTime = Date.now() - startTime
        
        // Handle different response states
        if (response.status?.state === 'SUCCEEDED' && response.result) {
          return this.parseQueryResult(response, executionTime)
        } else if (response.status?.state === 'RUNNING' || response.status?.state === 'PENDING') {
          // Poll for results
          return await this.pollForResults(response.statement_id, executionTime)
        } else if (response.error) {
          throw new Error(`Query error: ${response.error.message || JSON.stringify(response.error)}`)
        } else {
          throw new Error(`Unexpected query state: ${response.status?.state || 'unknown'}`)
        }
        
      } finally {
        // Clean up temporary file
        try {
          await fs.unlink(queryFile)
        } catch (error) {
          // Ignore cleanup errors
        }
      }
      
    } catch (error) {
      const executionTime = Date.now() - startTime
      console.error(`❌ CLI query execution error (${executionTime}ms):`, error)
      throw error
    }
  }

  /**
   * Poll for query results using CLI
   */
  private async pollForResults(statementId: string, startTime: number): Promise<QueryResult> {
    const maxAttempts = 30 // 30 seconds max
    const pollInterval = 1000 // 1 second
    
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise(resolve => setTimeout(resolve, pollInterval))
      
      try {
        const statusCommand = `api get /api/2.0/sql/statements/${statementId} --profile ${this.profileName}`
        const output = await this.executeCLICommand(statusCommand)
        const statusData = JSON.parse(output)
        
        if (statusData.status?.state === 'SUCCEEDED' && statusData.result) {
          const executionTime = Date.now() - startTime
          return this.parseQueryResult(statusData, executionTime)
        }
        
        if (statusData.status?.state === 'FAILED' || statusData.status?.state === 'CANCELED') {
          throw new Error(`Query ${statusData.status.state.toLowerCase()}: ${statusData.error?.message || 'Unknown error'}`)
        }
        
        console.log(`⏳ Query still running... (attempt ${attempt + 1}/${maxAttempts})`)
        
      } catch (error) {
        console.error(`Polling error on attempt ${attempt + 1}:`, error)
        if (attempt === maxAttempts - 1) throw error
      }
    }
    
    throw new Error('Query timeout: exceeded maximum polling time')
  }

  /**
   * Parse query results from Databricks API response
   */
  private parseQueryResult(response: any, executionTime: number): QueryResult {
    if (!response.result || !response.result.data_array || !response.result.schema) {
      return {
        columns: [],
        rows: [],
        rowCount: 0,
        executionTime
      }
    }

    const columns = response.result.schema.columns.map((col: any) => col.name)
    const rows = response.result.data_array.slice(0, 50) // Limit to 50 rows
    
    console.log(`✅ CLI query executed successfully: ${rows.length} rows returned in ${executionTime}ms`)
    
    return {
      columns,
      rows,
      rowCount: rows.length,
      executionTime
    }
  }

  /**
   * Test connection using CLI
   */
  async testConnection(): Promise<boolean> {
    try {
      console.log('🧪 Testing Databricks CLI connection...')
      
      // Test by listing warehouses
      const warehouses = await this.getWarehouses()
      
      if (warehouses.length > 0) {
        console.log(`✅ CLI connection test successful - found ${warehouses.length} warehouses`)
        return true
      }
      
      console.log('❌ No warehouses found - connection may have issues')
      return false
      
    } catch (error) {
      console.error('❌ Databricks CLI connection test failed:', error)
      return false
    }
  }

  /**
   * Check if CLI is properly configured
   */
  async isConfigured(): Promise<boolean> {
    try {
      await this.loadProfile()
      return true
    } catch (error) {
      return false
    }
  }

  /**
   * Get current profile information
   */
  async getProfileInfo(): Promise<DatabricksProfile | null> {
    try {
      return await this.loadProfile()
    } catch (error) {
      return null
    }
  }
}

// Export the QueryResult interface for use in other modules
export type { QueryResult }
