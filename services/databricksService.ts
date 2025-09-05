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

import { DBSQLClient } from '@databricks/sql'

/**
 * Databricks Service for AI Telemetry Assistant
 * 
 * This service provides secure, read-only access to the Databricks silver layer database.
 * It includes SQL injection prevention, query validation, and result formatting.
 */

// Databricks connection configuration
const DATABRICKS_CONFIG = {
  serverHostname: 'adb-3080967644036804.4.azuredatabricks.net',
  httpPath: '/sql/protocolv1/o/3080967644036804/0107-111252-tdyf4ej3',
  authFlow: 2,
  tokenCachePassPhrase: 'YOUR_TOKEN_PASSPHRASE_HERE', // Replace with actual token passphrase
  catalog: 'hive_metastore',
  schema: 'navsdksilver_amigo'
}

// Global connection instance
let dbClient: DBSQLClient | null = null
let dbSession: any = null

/**
 * Initialize connection to Databricks
 */
async function initializeDatabricksConnection(): Promise<void> {
  if (dbClient && dbSession) {
    return // Already connected
  }

  try {
    console.log('Initializing Databricks connection...')
    
    // Create client with connection config
    dbClient = new DBSQLClient({
      serverHostname: DATABRICKS_CONFIG.serverHostname,
      httpPath: DATABRICKS_CONFIG.httpPath,
      accessToken: DATABRICKS_CONFIG.tokenCachePassPhrase,
    } as any) // Temporary type override until we get the exact API
    
    dbSession = await dbClient.openSession()

    console.log('Databricks connection established successfully')
  } catch (error) {
    console.error('Failed to initialize Databricks connection:', error)
    throw new Error(`Database connection failed: ${error}`)
  }
}

/**
 * Close Databricks connection
 */
async function closeDatabricksConnection(): Promise<void> {
  try {
    if (dbSession) {
      await dbSession.close()
      dbSession = null
    }
    if (dbClient) {
      await dbClient.close()
      dbClient = null
    }
    console.log('Databricks connection closed')
  } catch (error) {
    console.error('Error closing Databricks connection:', error)
  }
}

export interface QueryResult {
  columns: string[]
  rows: any[][]
  rowCount: number
  executionTime: number
}

export interface DatabaseSchema {
  tables: TableInfo[]
}

export interface TableInfo {
  name: string
  schema: string
  columns: ColumnInfo[]
  description?: string
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  description?: string
}

/**
 * Validates that a SQL query is read-only (SELECT statements only)
 * @param query - The SQL query to validate
 * @returns true if query is valid, false otherwise
 */
export function validateReadOnlyQuery(query: string): boolean {
  // Remove comments and normalize whitespace
  const cleanQuery = query
    .replace(/--.*$/gm, '') // Remove single-line comments
    .replace(/\/\*[\s\S]*?\*\//g, '') // Remove multi-line comments
    .replace(/\s+/g, ' ') // Normalize whitespace
    .trim()
    .toLowerCase()

  // Check if query starts with SELECT
  if (!cleanQuery.startsWith('select')) {
    return false
  }

  // List of forbidden keywords that could modify data
  const forbiddenKeywords = [
    'insert', 'update', 'delete', 'drop', 'create', 'alter', 
    'truncate', 'merge', 'exec', 'execute', 'call', 'declare',
    'set', 'grant', 'revoke', 'commit', 'rollback', 'savepoint'
  ]

  // Check for forbidden keywords
  for (const keyword of forbiddenKeywords) {
    if (cleanQuery.includes(keyword)) {
      return false
    }
  }

  return true
}

/**
 * Sanitizes a SQL query by removing potentially dangerous elements
 * @param query - The SQL query to sanitize
 * @returns sanitized query
 */
export function sanitizeQuery(query: string): string {
  // Basic sanitization - remove semicolons at the end to prevent multiple statements
  return query.replace(/;\s*$/, '').trim()
}

/**
 * Formats query results for display to the user
 * @param result - The raw query result
 * @returns formatted string for display
 */
export function formatQueryResults(result: QueryResult): string {
  if (result.rowCount === 0) {
    return "No results found."
  }

  // Create a simple table format
  const header = result.columns.join(' | ')
  const separator = result.columns.map(() => '---').join(' | ')
  
  const rows = result.rows.slice(0, 50).map(row => // Limit to 50 rows for display
    row.map(cell => cell === null ? 'NULL' : String(cell)).join(' | ')
  )

  let output = `**Query Results** (${result.rowCount} rows, ${result.executionTime}ms)\n\n`
  output += `| ${header} |\n`
  output += `| ${separator} |\n`
  
  for (const row of rows) {
    output += `| ${row} |\n`
  }

  if (result.rowCount > 50) {
    output += `\n*Note: Only showing first 50 rows out of ${result.rowCount} total rows.*`
  }

  return output
}


/**
 * Generates a system prompt with database schema context for the AI Telemetry Assistant
 */
export async function generateTelemetrySystemPrompt(): Promise<string> {
  const schema = await getDatabaseSchema()
  
  let schemaDescription = "You have access to the following database tables:\n\n"
  
  for (const table of schema.tables) {
    schemaDescription += `**${table.schema}.${table.name}**\n`
    schemaDescription += `${table.description}\n`
    schemaDescription += "Columns:\n"
    
    for (const column of table.columns) {
      schemaDescription += `- ${column.name} (${column.type}${column.nullable ? ', nullable' : ', required'})`
      if (column.description) {
        schemaDescription += `: ${column.description}`
      }
      schemaDescription += "\n"
    }
    schemaDescription += "\n"
  }

  return `You are an AI Telemetry Assistant integrated into Chatty. Your role is to help users analyze navigation and telemetry data by generating and executing SQL queries against our Databricks silver layer database.

CAPABILITIES:
- Generate SQL queries based on user requests
- Execute read-only queries on navigation telemetry data
- Provide insights and analysis of the results
- Ask clarifying questions to better understand user intent
- Suggest follow-up queries for deeper analysis

CONSTRAINTS:
- You can ONLY execute SELECT statements (read-only access)
- No data modification operations (INSERT, UPDATE, DELETE, etc.)
- Queries are automatically validated for security
- Results are limited to 50 rows for display purposes
- Always prioritize data privacy and security

DATABASE SCHEMA:
${schemaDescription}

STRICTLY FOLLOW THE DATABASE SCHEMA AND COLUMN NAMES. DO NOT MAKE UP ANYTHING. ONLY USE THE COLUMNS AND TABLES THAT ARE IN THE SCHEMA.

SAMPLE WORKING QUERIES (use these as reference for query patterns):

1. Calculate MostProbablePathReset events per km and per hour by country/date/fleet:
\`\`\`sql
SELECT
    results.Country,
    results.TraceDate,
    results.Trace_FLEET,
    SUM(results.events_count) AS mpp_events,
    SUM(results.Duration) AS hours,
    SUM(results.Distance_Km) AS distance,
    SUM(results.events_count) / SUM(results.Duration) AS events_per_hr,
    SUM(results.events_count) / SUM(results.Distance_Km) AS events_per_km
FROM (
    SELECT
        mpp_results.Trace_UUID,
        mpp_results.Trace_FLEET,
        mpp_results.TraceDate,
        mpp_results.events_count,
        meta.Duration,
        meta.Distance_Km,
        meta.Country
    FROM (
        SELECT
            Trace_UUID,
            Trace_FLEET,
            TraceDate,
            COUNT(*) AS events_count
        FROM navsdksilver_amigo.mostprobablepathreset
        GROUP BY Trace_UUID, Trace_FLEET, TraceDate
    ) AS mpp_results
    LEFT JOIN (
        SELECT
            UUID AS Trace_UUID,
            FLEET AS Trace_FLEET,
            TraceDate,
            Country,
            SUM(Duration) AS Duration,
            SUM(Distance_Km) AS Distance_Km
        FROM navsdksilver_amigo.trace_meta
        GROUP BY UUID, FLEET, TraceDate, Country
    ) AS meta
    ON mpp_results.Trace_UUID = meta.Trace_UUID
        AND mpp_results.Trace_FLEET = meta.Trace_FLEET
) AS results
GROUP BY results.Country, results.TraceDate, results.Trace_FLEET;
\`\`\`

2. Get sequence of GPS positions and events in a trace:
\`\`\`sql
SELECT * FROM (
    SELECT Trace_UUID as UUID, Trace_FLEET AS FLEET, utc, lon, lat, 'mpp_reset' AS event_name, resetReason as event_type
    FROM navsdksilver_amigo.mostprobablepathreset
    UNION ALL
    SELECT Trace_UUID as UUID, Trace_FLEET AS FLEET, utc, lon, lat, 'navigation_session' as event_name, navigationEventType as event_type
    FROM navsdksilver_amigo.navigationsession
    UNION ALL
    SELECT UUID, FLEET, utc, lon, lat, 'reports' as event_name, null as event_type
    FROM navsdksilver_amigo.trace_reports
) AS combined_results
ORDER BY UUID, FLEET, utc;
\`\`\`

3. Get navigation session event counts per date and fleet:
\`\`\`sql
SELECT
    Report_Date,
    FLEET,
    SUM(API_Counts['NavigationSession']) as navigation_session_counts
FROM navsdksilver_amigo.trace_counts
GROUP BY Report_Date, FLEET;
\`\`\`

IMPORTANT QUERY GUIDELINES:
- Always use the full table name: navsdksilver_amigo.table_name
- Use proper column names as shown in the schema (case-sensitive)
- For map columns like API_Counts, use bracket notation: API_Counts['NavigationSession']
- Join tables using UUID/Trace_UUID and FLEET/Trace_FLEET fields
- Use appropriate date filtering and grouping for time-based analysis

RESPONSE FORMAT:
1. First, understand the user's question and ask for clarification if needed
2. Generate an appropriate SQL query following the patterns above
3. Execute the query and present results in a clear, formatted way
4. Provide insights or analysis based on the results
5. Suggest follow-up questions or additional analysis opportunities

Remember to be helpful, accurate, and security-conscious in all interactions. If you're unsure about a query or need more context, always ask the user for clarification.`
}

/**
 * Execute SQL query against Databricks
 */
export async function executeQuery(query: string): Promise<QueryResult> {
  const startTime = Date.now()
  
  try {
    // Ensure connection is initialized
    await initializeDatabricksConnection()
    
    if (!dbSession) {
      throw new Error('Database session not initialized')
    }

    console.log(`Executing query: ${query.substring(0, 100)}...`)
    
    // Execute the query
    const queryOperation = await dbSession.executeStatement(query, {
      runAsync: false,
      maxRows: 50 // Limit results to 50 rows
    })

    // Get the results
    const result = await queryOperation.fetchAll()
    await queryOperation.close()

    const executionTime = Date.now() - startTime

    // Extract column names from the result metadata
    const columns: string[] = []
    const rows: any[][] = []
    
    if (result && Array.isArray(result)) {
      // If result is an array of objects (typical Databricks response)
      if (result.length > 0) {
        // Get column names from the first row's keys
        columns.push(...Object.keys(result[0]))
        
        // Convert each row to array format
        for (const row of result.slice(0, 50)) { // Limit to 50 rows
          rows.push(columns.map(col => row[col]))
        }
      }
    }

    console.log(`Query executed successfully: ${rows.length} rows returned in ${executionTime}ms`)

    return {
      columns,
      rows,
      rowCount: rows.length,
      executionTime
    }

  } catch (error) {
    const executionTime = Date.now() - startTime
    console.error('Query execution error:', error)
    throw new Error(`Query execution failed: ${error}`)
  }
}

/**
 * Get complete database schema from the actual navsdksilver_amigo database
 * This includes all 57 tables with their exact column definitions from db-schema.txt
 */

export async function getDatabaseSchema(): Promise<DatabaseSchema> {
  const tables: TableInfo[] = [
    {
      name: "announcementcollision",
      schema: DATABRICKS_CONFIG.schema,
      description: "Announcement collision events with GPS coordinates and announcement details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "preferredAnnouncement_endOffset", type: "double", nullable: true },
        { name: "preferredAnnouncement_functionalRoadClass", type: "int", nullable: true },
        { name: "preferredAnnouncement_locale", type: "string", nullable: true },
        { name: "preferredAnnouncement_priority", type: "string", nullable: true },
        { name: "preferredAnnouncement_priorityNumber", type: "int", nullable: true },
        { name: "preferredAnnouncement_roadSpeed", type: "double", nullable: true },
        { name: "preferredAnnouncement_source", type: "string", nullable: true },
        { name: "preferredAnnouncement_ssmlMessage", type: "string", nullable: true },
        { name: "preferredAnnouncement_startOffset", type: "double", nullable: true },
        { name: "preferredAnnouncement_type", type: "string", nullable: true },
        { name: "preferredAnnouncement_urbanArea", type: "boolean", nullable: true },
        { name: "ignoredAnnouncements_endOffset", type: "array<double>", nullable: true },
        { name: "ignoredAnnouncements_functionalRoadClass", type: "array<int>", nullable: true },
        { name: "ignoredAnnouncements_locale", type: "array<string>", nullable: true },
        { name: "ignoredAnnouncements_priority", type: "array<string>", nullable: true },
        { name: "ignoredAnnouncements_priorityNumber", type: "array<int>", nullable: true },
        { name: "ignoredAnnouncements_roadSpeed", type: "array<double>", nullable: true },
        { name: "ignoredAnnouncements_source", type: "array<string>", nullable: true },
        { name: "ignoredAnnouncements_ssmlMessage", type: "array<string>", nullable: true },
        { name: "ignoredAnnouncements_startOffset", type: "array<double>", nullable: true },
        { name: "ignoredAnnouncements_type", type: "array<string>", nullable: true },
        { name: "ignoredAnnouncements_urbanArea", type: "array<boolean>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "preferredAnnouncement_announcementId", type: "bigint", nullable: true },
        { name: "ignoredAnnouncements_announcementId", type: "array<bigint>", nullable: true }
      ]
    },
    {
      name: "autocompleteapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Autocomplete API call events with response details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "batterystatus",
      schema: DATABRICKS_CONFIG.schema,
      description: "Battery status information for electric vehicles",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "auxiliaryConsumptionW", type: "float", nullable: true },
        { name: "batteryTemperature", type: "float", nullable: true },
        { name: "chargePercent", type: "float", nullable: true },
        { name: "chargeWh", type: "float", nullable: true },
        { name: "consumedAuxiliaryEnergyWh", type: "float", nullable: true },
        { name: "displayedBatteryPercent", type: "float", nullable: true },
        { name: "estimatedRemainingRange", type: "double", nullable: true },
        { name: "lowPowerConsumptionW", type: "float", nullable: true },
        { name: "maxChargeWh", type: "float", nullable: true },
        { name: "maxTargetBatteryTemperature", type: "float", nullable: true },
        { name: "measuredAuxiliaryConsumptionW", type: "float", nullable: true },
        { name: "minTargetBatteryTemperature", type: "float", nullable: true },
        { name: "chargeType", type: "array<string>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "chargeValues", type: "array<struct<chargeType:string,chargeWh:float>>", nullable: true },
        { name: "maxChargeValues", type: "array<struct<chargeType:string,chargeWh:float>>", nullable: true }
      ]
    },
    {
      name: "chargingstatus",
      schema: DATABRICKS_CONFIG.schema,
      description: "Charging status and predictions for electric vehicles",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "chargeWh", type: "float", nullable: true },
        { name: "chargingActivityType", type: "string", nullable: true },
        { name: "maxMeasuredParkPower", type: "float", nullable: true },
        { name: "maxParkPower", type: "float", nullable: true },
        { name: "parkUUID", type: "string", nullable: true },
        { name: "predictedChargeAtDeparture", type: "float", nullable: true },
        { name: "predictedChargingEndTimestamp", type: "bigint", nullable: true },
        { name: "proposedConnectorType", type: "string", nullable: true },
        { name: "proposedCurrentType", type: "string", nullable: true },
        { name: "roadType", type: "string", nullable: true },
        { name: "waypointType", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "connectivitystatechange",
      schema: DATABRICKS_CONFIG.schema,
      description: "Connectivity state changes and connection types",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "connectivityState", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "connectionType", type: "string", nullable: true }
      ]
    },
    {
      name: "datametricsbundle",
      schema: DATABRICKS_CONFIG.schema,
      description: "Comprehensive data metrics including cache, download, upload, and corruption metrics",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "cacheRequestMetrics", type: "array<struct<cacheRequestStatus:string,dataType:string,id:bigint>>", nullable: true },
        { name: "dataCorruptionMetrics", type: "array<struct<dataErrorType:string,dataOrigin:string,dataType:string,id:bigint>>", nullable: true },
        { name: "dataDownloadMetrics", type: "array<struct<connectionType:string,dataSize:bigint,dataType:string,durationMillis:bigint,httpResponseGroup:string,transferDuration:bigint,triggerType:string,id:bigint>>", nullable: true },
        { name: "dataUpdatedMetrics", type: "array<struct<blockedByReadersDuration:bigint,blockedByReadersDurationMillis:bigint,count:int,dataType:string,timeToApplyDuration:bigint,timeToApplyDurationMillis:bigint>>", nullable: true },
        { name: "dataUploadMetrics", type: "array<struct<connectionType:string,dataSize:bigint,dataType:string,durationMillis:bigint,httpResponseGroup:string,transferDuration:bigint,triggerType:string,id:bigint>>", nullable: true },
        { name: "summaryCacheRequestMetrics", type: "array<struct<cacheRequestStatus:string,dataType:string,count:bigint>>", nullable: true },
        { name: "summaryUploadMetrics", type: "array<struct<connectionType:string,dataSize:bigint,dataType:string,durationMillis:bigint,httpResponseGroup:string,transferDuration:bigint,triggerType:string,count:bigint>>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "cacheFlushMetrics", type: "array<struct<cacheRequestStatus:string,dataType:string,id:bigint,cacheType:string,count:int,flushedSizeBytes:int,reason:string>>", nullable: true },
        { name: "summaryDownloadMetrics", type: "array<struct<connectionType:string,dataSize:bigint,dataType:string,httpResponseGroup:string,transferDuration:bigint,triggerType:string,count:bigint>>", nullable: true },
        { name: "dataDownloadedAfterEvictionMetrics", type: "array<struct<count:int,dataType:string,daysSinceEvicted:int>>", nullable: true },
        { name: "dataEvictedMetrics", type: "array<struct<count:int,dataType:string,daysSinceLastUsed:int,evictionTriggerType:string,tileExpiredCount:int>>", nullable: true }
      ]
    },
    {
      name: "datametricsbundle_cacherequestmetrics",
      schema: DATABRICKS_CONFIG.schema,
      description: "Flattened cache request metrics from data metrics bundle",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "utc", type: "bigint", nullable: true },
        { name: "cacheRequestStatus", type: "string", nullable: true },
        { name: "dataType", type: "string", nullable: true },
        { name: "id", type: "bigint", nullable: true }
      ]
    },
    {
      name: "datametricsbundle_summarycacherequestmetrics",
      schema: DATABRICKS_CONFIG.schema,
      description: "Flattened summary cache request metrics from data metrics bundle",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "utc", type: "bigint", nullable: true },
        { name: "cacheRequestStatus", type: "string", nullable: true },
        { name: "dataType", type: "string", nullable: true },
        { name: "count", type: "bigint", nullable: true }
      ]
    },
    {
      name: "datametricsbundle_summarydownloadmetrics",
      schema: DATABRICKS_CONFIG.schema,
      description: "Flattened summary download metrics from data metrics bundle",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "utc", type: "bigint", nullable: true },
        { name: "connectionType", type: "string", nullable: true },
        { name: "dataSize", type: "bigint", nullable: true },
        { name: "dataType", type: "string", nullable: true },
        { name: "httpResponseGroup", type: "string", nullable: true },
        { name: "transferDuration", type: "bigint", nullable: true },
        { name: "triggerType", type: "string", nullable: true },
        { name: "count", type: "bigint", nullable: true }
      ]
    },
    {
      name: "datastore",
      schema: DATABRICKS_CONFIG.schema,
      description: "Data store events and configuration information",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dataStoreEventType", type: "string", nullable: true },
        { name: "navigationTileStoreConfiguration", type: "struct<geopoliticalView:string,maxCacheSizeBytes:bigint,prefetchingAreaRadius:double,prefetchingCorridorWidth:double,prefetchingMinCorridorLength:double,tileRefreshPeriod:bigint,storeType:string>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "diskSpaceUsed", type: "struct<configuredMaxSizeBytes:bigint,count:bigint,dataType:string,inCacheSizeBytes:bigint,onDiskSizeBytes:bigint>", nullable: true }
      ]
    },
    {
      name: "datastore_test",
      schema: DATABRICKS_CONFIG.schema,
      description: "Test version of data store events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dataStoreEventType", type: "string", nullable: true },
        { name: "navigationTileStoreConfiguration", type: "struct<geopoliticalView:string,maxCacheSizeBytes:bigint,prefetchingAreaRadius:double,prefetchingCorridorWidth:double,prefetchingMinCorridorLength:double,tileRefreshPeriod:bigint,storeType:string>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "diskSpaceUsed", type: "struct<configuredMaxSizeBytes:bigint,count:bigint,dataType:string,inCacheSizeBytes:bigint,onDiskSizeBytes:bigint>", nullable: true }
      ]
    },
    {
      name: "decodedhazard",
      schema: DATABRICKS_CONFIG.schema,
      description: "Decoded hazard information with OpenLR location references",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "decodeTime", type: "int", nullable: true },
        { name: "hazardType", type: "string", nullable: true },
        { name: "isIncompleteMapData", type: "boolean", nullable: true },
        { name: "locationCategory", type: "string", nullable: true },
        { name: "matchedSegmentStretches", type: "array<struct<segmentEndLocation:struct<lon:double,lat:double,alt:double>,segmentMatchStatus:string,segmentStartLocation:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "openLRDecodedLength", type: "double", nullable: true },
        { name: "openLRDecoderDataVersion", type: "int", nullable: true },
        { name: "openLRDecoderType", type: "string", nullable: true },
        { name: "openLRDecodingStatus", type: "string", nullable: true },
        { name: "openLRLocationRef", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "mapDataSource", type: "string", nullable: true }
      ]
    },
    {
      name: "deviceperformance",
      schema: DATABRICKS_CONFIG.schema,
      description: "Device performance metrics including CPU usage and frame render times",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "averageCpuUsagePercent", type: "float", nullable: true },
        { name: "averageFrameRenderTime", type: "float", nullable: true },
        { name: "cpuUsagePercentiles", type: "array<struct<point:string,score:float>>", nullable: true },
        { name: "frameRenderTimePercentiles", type: "array<struct<point:string,score:float>>", nullable: true },
        { name: "maxTotalMemoryUsageSizeBytes", type: "bigint", nullable: true },
        { name: "samplingPeriod", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "evenumerationapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "EV enumeration API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "evSearchEnumerationType", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "evpoidetailsapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "EV POI details API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "evsearchapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "EV search API call events with filter and preference details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "cpoFilterApplied", type: "boolean", nullable: true },
        { name: "cpoPreferenceApplied", type: "boolean", nullable: true },
        { name: "emspFilterApplied", type: "boolean", nullable: true },
        { name: "emspPreferenceApplied", type: "boolean", nullable: true },
        { name: "geobiasProvided", type: "boolean", nullable: true },
        { name: "geopoliticalView", type: "string", nullable: true },
        { name: "nearbyPoiCategoriesRequested", type: "boolean", nullable: true },
        { name: "plugAndChargeFilterApplied", type: "boolean", nullable: true },
        { name: "rectangleGeometryProvided", type: "boolean", nullable: true },
        { name: "routeProvided", type: "boolean", nullable: true },
        { name: "searchLocation", type: "struct<lon:double,lat:double,alt:double>", nullable: true },
        { name: "statusFilterApplied", type: "boolean", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "failedtrafficapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Failed traffic API call events with failure reasons",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "additionalInformation", type: "string", nullable: true },
        { name: "failedAPICall", type: "string", nullable: true },
        { name: "failureMessage", type: "string", nullable: true },
        { name: "failureReason", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "horizontraffic",
      schema: DATABRICKS_CONFIG.schema,
      description: "Horizon traffic information and conditions",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "ageOnClient", type: "bigint", nullable: true },
        { name: "category", type: "string", nullable: true },
        { name: "mapDataSource", type: "string", nullable: true },
        { name: "routeSource", type: "string", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "trafficConditionType", type: "string", nullable: true },
        { name: "trafficLocation", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "hybridnavigation",
      schema: DATABRICKS_CONFIG.schema,
      description: "Hybrid navigation events and fallback reasons",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dataSource", type: "string", nullable: true },
        { name: "domain", type: "string", nullable: true },
        { name: "fallbackRouteReplanReason", type: "string", nullable: true },
        { name: "navigationType", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "lanelevelguidancesessionend",
      schema: DATABRICKS_CONFIG.schema,
      description: "Lane level guidance session end events with coverage bounds",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dataCoverageBounds", type: "struct<end:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>,start:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "scenarioBounds", type: "struct<end:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>,start:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "lanelevelguidancestats",
      schema: DATABRICKS_CONFIG.schema,
      description: "Lane level guidance statistics and failed scenarios",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "failurePercent", type: "float", nullable: true },
        { name: "numberOfLaneScenarios", type: "int", nullable: true },
        { name: "failedScenarios", type: "array<struct<endPosition:struct<lon:double,lat:double,alt:double>,failureReason:string,startPosition:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "lanelevelvisualizationsessionstats",
      schema: DATABRICKS_CONFIG.schema,
      description: "Lane level visualization session statistics with state changes",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "result", type: "string", nullable: true },
        { name: "stateChanges", type: "array<struct<location:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>,state:string,value:boolean>>", nullable: true },
        { name: "stretch", type: "struct<end:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>,start:struct<distanceOnRoute:double,positionOnRoute:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "maploaded",
      schema: DATABRICKS_CONFIG.schema,
      description: "Map loading events with timing and configuration details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dpi", type: "int", nullable: true },
        { name: "mapInitializationDuration", type: "bigint", nullable: true },
        { name: "mapLoadingDuration", type: "bigint", nullable: true },
        { name: "mapRenderer", type: "string", nullable: true },
        { name: "width", type: "int", nullable: true },
        { name: "height", type: "int", nullable: true },
        { name: "sceneReadyDuration", type: "bigint", nullable: true },
        { name: "styleLoadingDuration", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "uiFrameworkType", type: "string", nullable: true },
        { name: "initialViewportCameraMode", type: "string", nullable: true }
      ]
    },
    {
      name: "mapmatchjump",
      schema: DATABRICKS_CONFIG.schema,
      description: "Map match jump events with road properties and matching results",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "distanceToPrevCrossing", type: "double", nullable: true },
        { name: "inputProcessor", type: "string", nullable: true },
        { name: "jumpDistance", type: "double", nullable: true },
        { name: "matcherType", type: "string", nullable: true },
        { name: "navigationType", type: "string", nullable: true },
        { name: "roadProperties", type: "struct<bridge:boolean,bridgeName:string,complexIntersection:boolean,dividedRoad:boolean,drivingSide:string,overpass:boolean,roadCondition:string,roadType:string,tollRoad:boolean,transitProhibited:boolean,tunnel:boolean,tunnelName:string,underpass:boolean,", nullable: true },
        { name: "timeToPrevCrossingSecs", type: "bigint", nullable: true },
        { name: "mapMatchingResults", type: "array<struct<alternativeLocations:array<struct<bestMatchedPosition:struct<lon:double,lat:double,alt:double>,lineSegmentBearing:float,matchingConfidence:int,offRoad:boolean>>,elapsedTimeNanos:bigint,followedRoutesCount:int,horizontalAccuracy:float,location", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "isPathExpansionEnabled", type: "boolean", nullable: true }
      ]
    },
    {
      name: "mapstyleloaded",
      schema: DATABRICKS_CONFIG.schema,
      description: "Map style loading events with style details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "darkStyle", type: "boolean", nullable: true },
        { name: "styleChecksum", type: "string", nullable: true },
        { name: "styleUri", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "mostprobablepathreset",
      schema: DATABRICKS_CONFIG.schema,
      description: "Most Probable Path Reset events with GPS coordinates and reset reasons",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "hasRoute", type: "boolean", nullable: true },
        { name: "matchedBearing", type: "float", nullable: true },
        { name: "matchedVehiclePosition_lon", type: "double", nullable: true },
        { name: "matchedVehiclePosition_lat", type: "double", nullable: true },
        { name: "matchedVehiclePosition_alt", type: "double", nullable: true },
        { name: "onRoute", type: "boolean", nullable: true },
        { name: "rawBearing", type: "float", nullable: true },
        { name: "rawVehiclePosition_lon", type: "double", nullable: true },
        { name: "rawVehiclePosition_lat", type: "double", nullable: true },
        { name: "rawVehiclePosition_alt", type: "double", nullable: true },
        { name: "resetReason", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "mqttconnectivityfailure",
      schema: DATABRICKS_CONFIG.schema,
      description: "MQTT connectivity failure events with failure details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "clientLibraryType", type: "string", nullable: true },
        { name: "clientTimeout", type: "bigint", nullable: true },
        { name: "clientType", type: "string", nullable: true },
        { name: "endpointUri", type: "string", nullable: true },
        { name: "failureReasonCode", type: "int", nullable: true },
        { name: "failureType", type: "string", nullable: true },
        { name: "keepAliveInterval", type: "bigint", nullable: true },
        { name: "tokenExpirationTimestamp", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "mqttconnectivitytimetoconnect",
      schema: DATABRICKS_CONFIG.schema,
      description: "MQTT connectivity time to connect measurements",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "clientLibraryType", type: "string", nullable: true },
        { name: "endpointUri", type: "string", nullable: true },
        { name: "timeToConnectDuration", type: "bigint", nullable: true },
        { name: "timeout", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "navigationsession",
      schema: DATABRICKS_CONFIG.schema,
      description: "Navigation session events with GPS coordinates and event types",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "navigationDataMode", type: "string", nullable: true },
        { name: "navigationEventType", type: "string", nullable: true },
        { name: "navigationResumeFailureReason", type: "string", nullable: true },
        { name: "navigationType", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "navsdkapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Navigation SDK API calls with detailed request information",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "evEnumerationRequestDetails", type: "struct<evSearchEnumerationType:string,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string>", nullable: true },
        { name: "evSearchRequestDetails", type: "struct<plugAndChargeFilterApplied:boolean,searchLocation:struct<lon:double,lat:double,alt:double>,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,respons", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestType", type: "string", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "reverseGeocoderRequestDetails", type: "struct<reverseGeocodeLocation:struct<lon:double,lat:double,alt:double>,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "vehicleBrandListRequestDetails", type: "struct<engineTypeFilterApplied:boolean,vehicleTypeFilterApplied:boolean,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTim", nullable: true },
        { name: "vehicleModelListRequestDetails", type: "struct<brandIdFilterApplied:boolean,engineTypeFilterApplied:boolean,vehicleTypeFilterApplied:boolean,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,resp", nullable: true },
        { name: "vehicleVariantMetadataListRequestDetails", type: "struct<brandIdFilterApplied:boolean,engineTypeFilterApplied:boolean,modelIdFilterApplied:boolean,vehicleTypeFilterApplied:boolean,utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseD", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "autocompleteApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string>", nullable: true },
        { name: "evPoiDetailsApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string>", nullable: true },
        { name: "parkingProbabilityApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string,parkingProbabilityPercent:float,searchLoca", nullable: true },
        { name: "poiDetailsApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string>", nullable: true },
        { name: "searchApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string,areaProvided:boolean,brandFilterApplied:bo", nullable: true },
        { name: "vehicleVariantMetadataByIdApiCall", type: "struct<utc:bigint,lon:double,lat:double,alt:double,byteSize:int,httpResponseCode:string,requestedDataSources:array<string>,responseDataSources:array<string>,responseStatus:string,responseTime:bigint,source:string>", nullable: true }
      ]
    },
    {
      name: "navsdksettings",
      schema: DATABRICKS_CONFIG.schema,
      description: "Navigation SDK settings and preferences",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "junctionViewMode", type: "string", nullable: true },
        { name: "preferredCPOCount", type: "int", nullable: true },
        { name: "preferredEMSPCount", type: "int", nullable: true },
        { name: "routeMergingFallbackStatus", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "parkingprobabilityapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Parking probability API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "parkingProbabilityPercent", type: "float", nullable: true },
        { name: "searchLocation", type: "struct<lon:double,lat:double,alt:double>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "poidetailsapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "POI details API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "reversegeocoderapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Reverse geocoder API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "reverseGeocodeLocation", type: "struct<lon:double,lat:double,alt:double>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "route",
      schema: DATABRICKS_CONFIG.schema,
      description: "Route information with waypoints, guidance, and EV charging details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "bytesize", type: "int", nullable: true },
        { name: "alternativeRoute", type: "struct<destination:struct<chargingParkUUID:string,distanceRemaining:double,evEnergyRequiredWh:float,point:struct<lon:double,lat:double,alt:double>,predictedChargingPowerW:float,trafficDelaySecs:int,transitTimeSecs:int,waypointType:string,suggestedChargeWh", nullable: true },
        { name: "audibleGuidance", type: "array<struct<instruction:string,language:string>>", nullable: true },
        { name: "avoidChargingParkUUIDs", type: "array<string>", nullable: true },
        { name: "backToRouteDataSource", type: "string", nullable: true },
        { name: "backToRouteFailedReason", type: "string", nullable: true },
        { name: "betterRouteProposalRemovedReason", type: "string", nullable: true },
        { name: "chargingParkUUIDs", type: "array<string>", nullable: true },
        { name: "destination", type: "struct<chargingParkUUID:string,distanceRemaining:double,evEnergyRequiredWh:float,point:struct<lon:double,lat:double,alt:double>,predictedChargingPowerW:float,trafficDelaySecs:int,transitTimeSecs:int,waypointType:string,suggestedChargeWh:float,chargingPark", nullable: true },
        { name: "destinationPosition", type: "struct<lon:double,lat:double,alt:double>", nullable: true },
        { name: "deviation", type: "struct<dataSources:struct<activeRouteDataSource:string,replannedRouteDataSource:string>,deviationPosition:struct<lon:double,lat:double,alt:double>,isAudibleLaneGuidanceActive:boolean,isLaneLevelNavigationActive:boolean,manualReplanConfiguration:struct<avo", nullable: true },
        { name: "distanceToForkPoint", type: "double", nullable: true },
        { name: "distanceTravelled", type: "double", nullable: true },
        { name: "energyConsumption", type: "struct<measuredEvEnergyWh:float,predictedEvEnergyWh:float>", nullable: true },
        { name: "evEnergyRequiredWh", type: "float", nullable: true },
        { name: "lifecycleType", type: "string", nullable: true },
        { name: "lowStateOfChargeAtArrival", type: "boolean", nullable: true },
        { name: "rejected", type: "struct<dataSources:struct<activeRouteDataSource:string,replannedRouteDataSource:string>,rejectedReason:string,replanReason:string,routeDifferences:struct<distanceDifference:double,numChargingStopsDifference:int,trafficDelayDifference:bigint,transitTimeSec", nullable: true },
        { name: "replan", type: "struct<dataSources:struct<activeRouteDataSource:string,replannedRouteDataSource:string>,deviationPosition:struct<lon:double,lat:double,alt:double>,isAudibleLaneGuidanceActive:boolean,isLaneLevelNavigationActive:boolean,manualReplanConfiguration:struct<avo", nullable: true },
        { name: "routeId", type: "string", nullable: true },
        { name: "routeManuallyActivatedReasons", type: "array<string>", nullable: true },
        { name: "routingOptions", type: "string", nullable: true },
        { name: "routingTripId", type: "string", nullable: true },
        { name: "transitTimeSecs", type: "int", nullable: true },
        { name: "visualGuidance", type: "array<struct<drivingSide:string,instructionPosition:struct<lon:double,lat:double,alt:double>,instructionType:string,manoeuvrePosition:struct<lon:double,lat:double,alt:double>,nextRoadTypes:array<array<string>>,previousInstructionType:string,previousRoadTy", nullable: true },
        { name: "waypoints", type: "array<struct<chargingParkUUID:string,distanceRemaining:double,evEnergyRequiredWh:float,point:struct<lon:double,lat:double,alt:double>,predictedChargingPowerW:float,trafficDelaySecs:int,transitTimeSecs:int,waypointType:string,suggestedChargeWh:float,chargi", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "arrivalDetectionMethod", type: "string", nullable: true },
        { name: "arrivalDetectionWaypointThreshold", type: "double", nullable: true },
        { name: "backToRouteCorridorRadius", type: "double", nullable: true },
        { name: "backToRouteLength", type: "double", nullable: true },
        { name: "backToRouteMode", type: "string", nullable: true },
        { name: "betterRouteProposalTransitionedFrom", type: "string", nullable: true },
        { name: "betterRouteProposalTransitionedTo", type: "string", nullable: true },
        { name: "computedAs", type: "string", nullable: true },
        { name: "distanceToBlockage", type: "double", nullable: true },
        { name: "routeReplanResult", type: "string", nullable: true },
        { name: "routePlanningErrorCode", type: "string", nullable: true },
        { name: "routeType", type: "string", nullable: true }
      ]
    },
    {
      name: "routemerging",
      schema: DATABRICKS_CONFIG.schema,
      description: "Route merging events and results",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "originalRouteDataSource", type: "string", nullable: true },
        { name: "replannedRouteDataSource", type: "string", nullable: true },
        { name: "routeId", type: "string", nullable: true },
        { name: "routeMergingFailureReason", type: "string", nullable: true },
        { name: "routeMergingResult", type: "string", nullable: true },
        { name: "routeMergingSummary", type: "struct<consumptionMergingSummary:struct<routeLegsTotalConsumptionWh:float,routePointsTotalConsumptionWh:float,routeSummaryTotalConsumptionWh:float>,mergedLastRoutePointOffset:double,mergedRouteLength:double,originalLastRoutePointOffset:double,originalRout", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "routeMergingFallbackReason", type: "string", nullable: true }
      ]
    },
    {
      name: "routemerging_singlelayer",
      schema: DATABRICKS_CONFIG.schema,
      description: "Single layer route merging events (flattened structure)",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "originalRouteDataSource", type: "string", nullable: true },
        { name: "replannedRouteDataSource", type: "string", nullable: true },
        { name: "routeId", type: "string", nullable: true },
        { name: "routeMergingFailureReason", type: "string", nullable: true },
        { name: "routeMergingResult", type: "string", nullable: true },
        { name: "routeMergingSummary_consumptionMergingSummary_routeLegsTotalConsumptionWh", type: "float", nullable: true },
        { name: "routeMergingSummary_consumptionMergingSummary_routePointsTotalConsumptionWh", type: "float", nullable: true },
        { name: "routeMergingSummary_consumptionMergingSummary_routeSummaryTotalConsumptionWh", type: "float", nullable: true },
        { name: "routeMergingSummary_mergedLastRoutePointOffset", type: "double", nullable: true },
        { name: "routeMergingSummary_mergedRouteLength", type: "double", nullable: true },
        { name: "routeMergingSummary_originalLastRoutePointOffset", type: "double", nullable: true },
        { name: "routeMergingSummary_originalRouteLength", type: "double", nullable: true },
        { name: "routeMergingSummary_routeLegsArrivalTimestamp", type: "bigint", nullable: true },
        { name: "routeMergingSummary_routeLegsTravelDuration", type: "bigint", nullable: true },
        { name: "routeMergingSummary_routePointsArrivalTimestamp", type: "bigint", nullable: true },
        { name: "routeMergingSummary_routePointsTravelDuration", type: "bigint", nullable: true },
        { name: "routeMergingSummary_routeSummaryArrivalTimestamp", type: "bigint", nullable: true },
        { name: "routeMergingSummary_routeSummaryTravelDuration", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "routeplanningresult",
      schema: DATABRICKS_CONFIG.schema,
      description: "Route planning results with itinerary and success/failure details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "computationMode", type: "string", nullable: true },
        { name: "itinerary", type: "struct<destination:struct<personalChargingCapability:string,destinationId:string>,planningCriteria:array<struct<prefer:string,vehicleType:string,avoids:array<string>>>,summaryPlanningCriteria:struct<avoids:array<string>,prefer:string,vehicleType:string>>", nullable: true },
        { name: "longDistanceEVRouting", type: "boolean", nullable: true },
        { name: "maxAlternatives", type: "int", nullable: true },
        { name: "planningFailure", type: "struct<planningErrorCode:string>", nullable: true },
        { name: "planningSuccess", type: "struct<plannedRoutes:array<struct<routeId:string,routeLegs:array<struct<routeLegLength:double,endOfLegChargingInformation:struct<isPlugAndChargeSupported:boolean,plannedChargingDuration:bigint>,travelDuration:bigint>>,routePlanningSummary:struct<tollPrice", nullable: true },
        { name: "routePlanningDuration", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "mapGeography", type: "string", nullable: true },
        { name: "mapType", type: "string", nullable: true },
        { name: "routeReconstructionMode", type: "string", nullable: true },
        { name: "isMinChargeAtFirstChargingStopSet", type: "boolean", nullable: true },
        { name: "isPlugAndChargePreferred", type: "boolean", nullable: true },
        { name: "isRouteUpdateRequested", type: "boolean", nullable: true },
        { name: "tollCostComputation", type: "string", nullable: true },
        { name: "isPoiRoutingWithEntryPoint", type: "boolean", nullable: true }
      ]
    },
    {
      name: "safetylocation",
      schema: DATABRICKS_CONFIG.schema,
      description: "Safety location information with OpenLR decoding",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "decodeTime", type: "int", nullable: true },
        { name: "isIncompleteMapData", type: "boolean", nullable: true },
        { name: "matchedSegmentStretches", type: "array<struct<segmentEndLocation:struct<lon:double,lat:double,alt:double>,segmentMatchStatus:string,segmentStartLocation:struct<lon:double,lat:double,alt:double>>>", nullable: true },
        { name: "openLRDecodedLength", type: "double", nullable: true },
        { name: "openLRDecoderDataVersion", type: "int", nullable: true },
        { name: "openLRDecoderType", type: "string", nullable: true },
        { name: "openLRDecodingStatus", type: "string", nullable: true },
        { name: "openLRLocationRef", type: "string", nullable: true },
        { name: "safetyLocationId", type: "int", nullable: true },
        { name: "safetyLocationType", type: "string", nullable: true },
        { name: "speedLimitMps", type: "float", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "mapDataSource", type: "string", nullable: true }
      ]
    },
    {
      name: "searchapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Search API call events with filters and parameters",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "areaProvided", type: "boolean", nullable: true },
        { name: "brandFilterApplied", type: "boolean", nullable: true },
        { name: "categoryFilterApplied", type: "boolean", nullable: true },
        { name: "countryCodeFilterApplied", type: "boolean", nullable: true },
        { name: "evConnectorTypeFilterApplied", type: "boolean", nullable: true },
        { name: "evMaxPowerFilterApplied", type: "boolean", nullable: true },
        { name: "evMinPowerFilterApplied", type: "boolean", nullable: true },
        { name: "fuelFilterApplied", type: "boolean", nullable: true },
        { name: "geobiasProvided", type: "boolean", nullable: true },
        { name: "geopoliticalView", type: "string", nullable: true },
        { name: "openingHoursRequested", type: "boolean", nullable: true },
        { name: "queryStringProvided", type: "boolean", nullable: true },
        { name: "resultTypesFilterApplied", type: "boolean", nullable: true },
        { name: "routeProvided", type: "boolean", nullable: true },
        { name: "sortOrderProvided", type: "boolean", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "searchrequest",
      schema: DATABRICKS_CONFIG.schema,
      description: "Search request events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "tilegapsstate",
      schema: DATABRICKS_CONFIG.schema,
      description: "Tile gaps state and resolution metrics",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "maximumTileGapResolutionTime", type: "bigint", nullable: true },
        { name: "meanTileGapResolutionTime", type: "bigint", nullable: true },
        { name: "noTileGapsTimePercent", type: "float", nullable: true },
        { name: "standardDeviationTileGapResolutionTime", type: "float", nullable: true },
        { name: "tileGapResolutions", type: "array<struct<tilesResolveCount:bigint,timestampBoundary:bigint>>", nullable: true },
        { name: "totalTileGapsImpact", type: "float", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trace_counts",
      schema: DATABRICKS_CONFIG.schema,
      description: "Aggregated counts of different API events per trace and date",
      columns: [
        { name: "UUID", type: "string", nullable: true },
        { name: "FLEET", type: "string", nullable: true },
        { name: "CORRELATION_ID", type: "string", nullable: true },
        { name: "API_Counts", type: "map<string,int>", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "Report_Date", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trace_meta",
      schema: DATABRICKS_CONFIG.schema,
      description: "Comprehensive trace metadata including device, vehicle, and geographic information",
      columns: [
        { name: "ID", type: "bigint", nullable: true },
        { name: "FLEET", type: "string", nullable: true },
        { name: "CORRELATION_ID", type: "string", nullable: true },
        { name: "ORGANISATION", type: "string", nullable: true },
        { name: "DEVICE_TYPE", type: "string", nullable: true },
        { name: "DEVICE_MANUF_NAME", type: "string", nullable: true },
        { name: "OS_NAME_AND_VERSION", type: "string", nullable: true },
        { name: "APPLICATION_NAME_AND_VERSION", type: "string", nullable: true },
        { name: "APPLICATION_VERSION", type: "int", nullable: true },
        { name: "BUILD_NUMBER", type: "int", nullable: true },
        { name: "TIME_RESOLUTION", type: "int", nullable: true },
        { name: "HORIZONTAL_RESOLUTION", type: "int", nullable: true },
        { name: "VERTICAL_RESOLUTION", type: "int", nullable: true },
        { name: "BEARING_DIVISIONS", type: "int", nullable: true },
        { name: "SPEED_RESOLUTION", type: "int", nullable: true },
        { name: "TIME_SPAN_fromTime", type: "timestamp", nullable: true },
        { name: "TIME_SPAN_toTime", type: "timestamp", nullable: true },
        { name: "TIME_SPAN_secs", type: "double", nullable: true },
        { name: "BOUNDS_west", type: "double", nullable: true },
        { name: "BOUNDS_south", type: "double", nullable: true },
        { name: "BOUNDS_east", type: "double", nullable: true },
        { name: "BOUNDS_north", type: "double", nullable: true },
        { name: "REGION", type: "string", nullable: true },
        { name: "USE", type: "string", nullable: true },
        { name: "EDITOR", type: "string", nullable: true },
        { name: "MANUFACTURE_DATE", type: "bigint", nullable: true },
        { name: "GPS_SENSOR", type: "string", nullable: true },
        { name: "VEHICLE", type: "string", nullable: true },
        { name: "GPS_FIRMWARE", type: "string", nullable: true },
        { name: "REPORT_INTERVAL_MS", type: "int", nullable: true },
        { name: "REPORT_COUNT", type: "int", nullable: true },
        { name: "FCD_VERSION", type: "string", nullable: true },
        { name: "REFINEMENT", type: "string", nullable: true },
        { name: "DECODER", type: "string", nullable: true },
        { name: "SENTINEL_TYPE", type: "string", nullable: true },
        { name: "MAP_VERSION", type: "string", nullable: true },
        { name: "UNDER_SCRUTINY", type: "boolean", nullable: true },
        { name: "UUID", type: "string", nullable: true },
        { name: "ANONYMISED", type: "boolean", nullable: true },
        { name: "SDK_VERSION", type: "string", nullable: true },
        { name: "VEHICLE_MANUFACTURER", type: "string", nullable: true },
        { name: "EAGLE_DEVICE_camera", type: "string", nullable: true },
        { name: "EAGLE_DEVICE_dbcVersion", type: "int", nullable: true },
        { name: "EAGLE_DEVICE_gpsReceiver", type: "string", nullable: true },
        { name: "EAGLE_DEVICE_version", type: "string", nullable: true },
        { name: "Country", type: "string", nullable: true },
        { name: "Distance_Km", type: "double", nullable: true },
        { name: "Duration", type: "double", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trace_reports",
      schema: DATABRICKS_CONFIG.schema,
      description: "Trace reports with GPS coordinates and timing information",
      columns: [
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "UUID", type: "string", nullable: true },
        { name: "FLEET", type: "string", nullable: true },
        { name: "CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "Report_Date", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trafficdatarequest",
      schema: DATABRICKS_CONFIG.schema,
      description: "Traffic data request events with size and timing information",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "dataRequestReason", type: "string", nullable: true },
        { name: "dataRequestStatus", type: "string", nullable: true },
        { name: "fromUtcMillis", type: "bigint", nullable: true },
        { name: "incomingSizeBytes", type: "int", nullable: true },
        { name: "outgoingSizeBytes", type: "int", nullable: true },
        { name: "toUtcMillis", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trafficstartuptimes",
      schema: DATABRICKS_CONFIG.schema,
      description: "Traffic startup time measurements",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "timeUntilFirstMapMatchedTrafficAvailable", type: "bigint", nullable: true },
        { name: "timeUntilFirstPosition", type: "bigint", nullable: true },
        { name: "timeUntilFirstTrafficAvailable", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "trafficupdateprocessedsummary",
      schema: DATABRICKS_CONFIG.schema,
      description: "Traffic update processing summary with event counts",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "fromUtcMillis", type: "bigint", nullable: true },
        { name: "mapName", type: "string", nullable: true },
        { name: "mapType", type: "string", nullable: true },
        { name: "numberOfAddedEvents", type: "int", nullable: true },
        { name: "numberOfAvailableEvents", type: "int", nullable: true },
        { name: "numberOfFailedEvents", type: "int", nullable: true },
        { name: "numberOfIncompleteMapDataEvents", type: "int", nullable: true },
        { name: "numberOfOutdatedEvents", type: "int", nullable: true },
        { name: "numberOfProcessedEvents", type: "int", nullable: true },
        { name: "numberOfRemovedEvents", type: "int", nullable: true },
        { name: "numberOfUpdatedEvents", type: "int", nullable: true },
        { name: "toUtcMillis", type: "bigint", nullable: true },
        { name: "updateReason", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "numberOfPartialEvents", type: "int", nullable: true },
        { name: "trafficFreshnessMillis", type: "bigint", nullable: true },
        { name: "receivedLaneLevelEvents", type: "int", nullable: true },
        { name: "numberOfRoutes", type: "int", nullable: true }
      ]
    },
    {
      name: "tripplanningresult",
      schema: DATABRICKS_CONFIG.schema,
      description: "Trip planning results with calculation details",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "calculationTimeMillis", type: "bigint", nullable: true },
        { name: "departurePosition_lon", type: "double", nullable: true },
        { name: "departurePosition_lat", type: "double", nullable: true },
        { name: "departurePosition_alt", type: "double", nullable: true },
        { name: "longDistanceEVRouting", type: "boolean", nullable: true },
        { name: "maxAlternatives", type: "int", nullable: true },
        { name: "planningErrorCode", type: "string", nullable: true },
        { name: "planningMode", type: "string", nullable: true },
        { name: "planningReason", type: "string", nullable: true },
        { name: "planningResult", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "updateregioninstalled",
      schema: DATABRICKS_CONFIG.schema,
      description: "Update region installation events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "errorCode", type: "string", nullable: true },
        { name: "fromVersion", type: "int", nullable: true },
        { name: "productId", type: "int", nullable: true },
        { name: "regionId", type: "smallint", nullable: true },
        { name: "toVersion", type: "int", nullable: true },
        { name: "updateDuration", type: "bigint", nullable: true },
        { name: "updateProcessDuration", type: "bigint", nullable: true },
        { name: "updateTrigger", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "updateregionskipped",
      schema: DATABRICKS_CONFIG.schema,
      description: "Update region skipped events with reasons",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "localUpdateRegionAgeDays", type: "int", nullable: true },
        { name: "minAgeDays", type: "int", nullable: true },
        { name: "productId", type: "int", nullable: true },
        { name: "regionId", type: "smallint", nullable: true },
        { name: "serverUpdateRegionSizeBytes", type: "int", nullable: true },
        { name: "serverUpdateRegionTimestamp", type: "bigint", nullable: true },
        { name: "updateTrigger", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "vehicle",
      schema: DATABRICKS_CONFIG.schema,
      description: "Vehicle information including specifications and capabilities",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "adrTunnelRestrictionCode", type: "string", nullable: true },
        { name: "commercialVehicle", type: "boolean", nullable: true },
        { name: "compatibleSocketOutletTypes", type: "array<string>", nullable: true },
        { name: "engineType", type: "string", nullable: true },
        { name: "fuelTypes", type: "array<string>", nullable: true },
        { name: "grossCombinedWeight", type: "int", nullable: true },
        { name: "hazmatCodes", type: "array<string>", nullable: true },
        { name: "manufacturer", type: "string", nullable: true },
        { name: "maxAxleWeight", type: "int", nullable: true },
        { name: "maxSpeed", type: "float", nullable: true },
        { name: "model", type: "string", nullable: true },
        { name: "modelYear", type: "int", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "vehicleInletTypes", type: "array<string>", nullable: true },
        { name: "vehicleType", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" },
        { name: "etcTransponderAvailability", type: "string", nullable: true },
        { name: "modelId", type: "string", nullable: true },
        { name: "nominalMaxChargeWh", type: "float", nullable: true },
        { name: "vehicleHeight", type: "double", nullable: true },
        { name: "vehicleLength", type: "double", nullable: true },
        { name: "vehicleWidth", type: "double", nullable: true },
        { name: "curbWeight", type: "int", nullable: true }
      ]
    },
    {
      name: "vehiclebrandlistapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Vehicle brand list API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "engineTypeFilterApplied", type: "boolean", nullable: true },
        { name: "vehicleTypeFilterApplied", type: "boolean", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "vehiclemodellistapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Vehicle model list API call events",
      columns: [
      ]
    },
    {
      name: "vehiclevariantmetadatabyidapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Vehicle variant metadata by ID API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "vehiclevariantmetadatalistapicall",
      schema: DATABRICKS_CONFIG.schema,
      description: "Vehicle variant metadata list API call events",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "httpResponseCode", type: "string", nullable: true },
        { name: "requestedDataSources", type: "array<string>", nullable: true },
        { name: "responseDataSources", type: "array<string>", nullable: true },
        { name: "responseStatus", type: "string", nullable: true },
        { name: "responseTime", type: "bigint", nullable: true },
        { name: "source", type: "string", nullable: true },
        { name: "brandIdFilterApplied", type: "boolean", nullable: true },
        { name: "engineTypeFilterApplied", type: "boolean", nullable: true },
        { name: "modelIdFilterApplied", type: "boolean", nullable: true },
        { name: "vehicleTypeFilterApplied", type: "boolean", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    },
    {
      name: "virtualhorizonavailability",
      schema: DATABRICKS_CONFIG.schema,
      description: "Virtual horizon availability state changes",
      columns: [
        { name: "Trace_UUID", type: "string", nullable: true },
        { name: "Trace_FLEET", type: "string", nullable: true },
        { name: "Trace_CORRELATION_ID", type: "string", nullable: true },
        { name: "utc", type: "bigint", nullable: true },
        { name: "lon", type: "double", nullable: true },
        { name: "lat", type: "double", nullable: true },
        { name: "alt", type: "double", nullable: true },
        { name: "byteSize", type: "int", nullable: true },
        { name: "fromUtcMillis", type: "bigint", nullable: true },
        { name: "invocationCount", type: "int", nullable: true },
        { name: "newState", type: "string", nullable: true },
        { name: "state", type: "string", nullable: true },
        { name: "toUtcMillis", type: "bigint", nullable: true },
        { name: "fromTime", type: "timestamp", nullable: true },
        { name: "Meta_LoadDate", type: "string", nullable: true },
        { name: "Meta_LoadPipelineName", type: "string", nullable: true },
        { name: "TraceDate", type: "string", nullable: true, description: "Partition key" }
      ]
    }
  ]

  console.log(`Complete schema loaded: ${tables.length} tables defined from real database`)
  return { tables }
}