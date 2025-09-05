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

import endent from "endent"
import {NextApiRequest, NextApiResponse} from "next"

import {getMessageAsStringOnlyText, Message} from "@/types/chat"
import {TelemetryBody} from "@/types/telemetry"
import {getAzureDeploymentIdForModelId} from "@/utils/app/azure"
import {
  OPENAI_API_HOST,
  OPENAI_API_TYPE,
  OPENAI_API_VERSION,
  OPENAI_AZURE_DEPLOYMENT_ID,
  OPENAI_ORGANIZATION
} from "@/utils/app/const"
import {trimForPrivacy} from "@/utils/app/privacy"
import {
  executeQuery,
  formatQueryResults,
  generateTelemetrySystemPrompt,
  sanitizeQuery,
  validateReadOnlyQuery
} from "@/services/databricksService"

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  try {
    const {messages, apiKey, modelId, databricksJdbcUrl, databricksTokenPassphrase} = req.body as TelemetryBody
    
    if (messages.length === 0) {
      return res.status(200).json("Please ask me a question about the telemetry data...")
    }

    const userMessage = getMessageAsStringOnlyText(messages[messages.length - 1]).trim()
    console.debug(`Telemetry query: ${trimForPrivacy(userMessage)}`)

    // Generate system prompt with database schema context
    const systemPrompt = await generateTelemetrySystemPrompt()

    // Create the telemetry analysis prompt
    const telemetryPrompt = endent`
    User Query: ${userMessage}

    Please analyze this request and:
    1. If it's asking for data analysis, generate an appropriate SQL query
    2. If it's a general question, provide helpful information about telemetry analysis
    3. If you need clarification, ask specific follow-up questions

    If generating a SQL query:
    - Use only SELECT statements (read-only)
    - Reference the available tables in the hive_metastore.navsdksilver_amigo schema
    - Include appropriate WHERE clauses for filtering
    - Use LIMIT for large result sets
    - Format the query clearly

    Respond in a conversational manner as the AI Telemetry Assistant.
    `

    const analysisMessage: Message = {role: "user", content: telemetryPrompt}

    // Prepare messages for OpenAI API
    const messagesForAI: Message[] = [
      {role: "system", content: systemPrompt},
      ...messages.slice(0, -1), // Previous conversation context
      analysisMessage
    ]

    // Call OpenAI API for initial analysis
    let url = `${OPENAI_API_HOST}/v1/chat/completions?api-version=${OPENAI_API_VERSION}`
    if (OPENAI_API_TYPE === "azure") {
      url = `${OPENAI_API_HOST}/openai/deployments/${getAzureDeploymentIdForModelId(
        OPENAI_AZURE_DEPLOYMENT_ID,
        modelId
      )}/chat/completions?api-version=${OPENAI_API_VERSION}`
    }

    console.debug(`Telemetry analysis: POST to ${OPENAI_API_TYPE}`)
    const primaryApiKey = apiKey || process.env.OPENAI_API_KEY

    const analysisRes = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        ...(OPENAI_API_TYPE === "openai" && {
          Authorization: `Bearer ${primaryApiKey}`
        }),
        ...(OPENAI_API_TYPE === "azure" && {
          "api-key": `${primaryApiKey}`
        }),
        ...(OPENAI_API_TYPE === "openai" &&
          OPENAI_ORGANIZATION && {
            "OpenAI-Organization": OPENAI_ORGANIZATION
          })
      },
      method: "POST",
      body: JSON.stringify({
        model: modelId,
        messages: messagesForAI,
        max_tokens: 2000,
        temperature: 0.3, // Lower temperature for more consistent SQL generation
        stream: false
      })
    })

    const {choices} = await analysisRes.json()
    let response = choices[0].message.content

    // Check if the response contains a SQL query
    const sqlMatch = response.match(/```sql\n([\s\S]*?)\n```/) || response.match(/```\n(SELECT[\s\S]*?)\n```/)
    
    if (sqlMatch) {
      const sqlQuery = sqlMatch[1].trim()
      console.debug(`Extracted SQL query: ${trimForPrivacy(sqlQuery)}`)

      // Validate and sanitize the query
      if (validateReadOnlyQuery(sqlQuery)) {
        const sanitizedQuery = sanitizeQuery(sqlQuery)
        
        try {
          // Execute the query against Databricks
          const queryResult = await executeQuery(sanitizedQuery)
          const formattedResults = formatQueryResults(queryResult)
          
          // Append results to the response
          response += `\n\n${formattedResults}`
          
          console.debug(`Query executed successfully, ${queryResult.rowCount} rows returned`)
        } catch (error) {
          console.error(`Query execution error: ${error}`)
          response += `\n\n**Query Execution Error:** ${error}`
        }
      } else {
        console.warn(`Invalid query rejected: ${trimForPrivacy(sqlQuery)}`)
        response += `\n\n**Security Notice:** The generated query contains non-SELECT operations and cannot be executed. Please modify your request to only retrieve data.`
      }
    }

    console.debug(`Telemetry response: ${trimForPrivacy(response)}`)
    res.status(200).json({answer: response})

  } catch (error) {
    console.error(`Telemetry API error: ${error}`)
    res.status(500).json({error: "An error occurred while processing your telemetry request."})
  }
}

export default handler
