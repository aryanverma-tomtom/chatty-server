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

import { NextApiRequest, NextApiResponse } from 'next'
import { v4 as uuidv4 } from 'uuid'
import { DatabricksOAuthService } from '@/services/databricksOAuthService'

/**
 * API endpoint to initiate Databricks OAuth2 authentication
 * 
 * This endpoint:
 * 1. Generates PKCE parameters and secure state
 * 2. Creates Databricks authorization URL
 * 3. Returns URL for popup window authentication
 * 
 * Called when user clicks "Connect to Databricks" in the UI
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ 
      error: 'Method not allowed',
      message: 'This endpoint only accepts POST requests'
    })
  }

  try {
    // Generate or use provided session ID
    const sessionId = req.body.sessionId || req.headers['x-session-id'] || uuidv4()
    
    console.log(`Initiating Databricks OAuth2 for session: ${sessionId}`)
    
    // Generate OAuth2 authorization URL using our service
    const { authUrl, state } = await DatabricksOAuthService.initiateAuth(sessionId)
    
    // Return auth URL and session info for frontend
    res.status(200).json({ 
      success: true,
      authUrl,
      state,
      sessionId,
      message: 'Please complete authentication in the popup window',
      instructions: [
        '1. A popup window will open with Databricks login',
        '2. Sign in with your company Microsoft Entra ID account', 
        '3. Grant permissions for SQL access',
        '4. The popup will close automatically when complete'
      ]
    })

    console.log(`✅ OAuth2 initiation successful for session: ${sessionId}`)

  } catch (error) {
    console.error('❌ OAuth2 initiation failed:', error)
    
    res.status(500).json({ 
      success: false,
      error: 'Failed to initiate Databricks authentication',
      message: error instanceof Error ? error.message : 'Unknown error occurred',
      details: 'Please try again or contact support if the issue persists'
    })
  }
}
