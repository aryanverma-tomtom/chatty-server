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
import { DatabricksOAuthService } from '@/services/databricksOAuthService'

/**
 * OAuth2 callback endpoint for Databricks authentication
 * 
 * This endpoint handles the redirect from Databricks after user authentication:
 * 1. Receives authorization code and state parameters
 * 2. Validates state for CSRF protection
 * 3. Exchanges code for access token using PKCE
 * 4. Tests the connection to ensure token works
 * 5. Closes popup and notifies parent window
 * 
 * This is where Databricks redirects after user completes authentication
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Handle both GET (direct callback) and POST (from HTML page) requests
  const isPost = req.method === 'POST'
  const { code, state, session_id, error, error_description } = isPost ? req.body : req.query

  // Handle OAuth2 error responses
  if (error) {
    console.error('❌ OAuth2 error from Databricks:', error, error_description)
    
    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Authentication Error</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; text-align: center; }
          .error { color: #dc3545; background: #f8d7da; padding: 20px; border-radius: 8px; margin: 20px 0; }
          .button { background: #007bff; color: white; padding: 10px 20px; border: none; border-radius: 4px; cursor: pointer; }
        </style>
      </head>
      <body>
        <h2>❌ Authentication Error</h2>
        <div class="error">
          <strong>Error:</strong> ${error}<br>
          ${error_description ? `<strong>Description:</strong> ${error_description}` : ''}
        </div>
        <p>Please close this window and try again.</p>
        <button class="button" onclick="window.close()">Close Window</button>
        <script>
          // Notify parent window of error
          if (window.opener) {
            window.opener.postMessage({
              type: 'DATABRICKS_AUTH_ERROR',
              error: '${error}',
              description: '${error_description || ''}'
            }, '*');
          }
          // Auto-close after 5 seconds
          setTimeout(() => window.close(), 5000);
        </script>
      </body>
      </html>
    `)
  }

  // Validate required parameters
  if (!code || !state || !session_id) {
    console.error('❌ Missing required OAuth2 callback parameters')
    
    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Authentication Error</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; text-align: center; }
          .error { color: #dc3545; background: #f8d7da; padding: 20px; border-radius: 8px; margin: 20px 0; }
          .button { background: #007bff; color: white; padding: 10px 20px; border: none; border-radius: 4px; cursor: pointer; }
        </style>
      </head>
      <body>
        <h2>❌ Authentication Error</h2>
        <div class="error">
          Missing required authentication parameters. Please try again.
        </div>
        <button class="button" onclick="window.close()">Close Window</button>
        <script>
          if (window.opener) {
            window.opener.postMessage({
              type: 'DATABRICKS_AUTH_ERROR',
              error: 'Missing required parameters'
            }, '*');
          }
          setTimeout(() => window.close(), 3000);
        </script>
      </body>
      </html>
    `)
  }

  try {
    console.log(`🔄 Processing OAuth2 callback for session: ${session_id}`)
    
    // Exchange authorization code for access token
    const { accessToken, expiresIn } = await DatabricksOAuthService.handleCallback(
      session_id as string,
      code as string,
      state as string
    )

    console.log(`✅ Token exchange successful for session: ${session_id}`)

    // Test the connection to ensure token works
    console.log('🧪 Testing Databricks connection with new token...')
    const isConnectionValid = await DatabricksOAuthService.testConnection(accessToken)
    
    if (!isConnectionValid) {
      throw new Error('Connection test failed - token may be invalid')
    }

    console.log('✅ Connection test successful - user is authenticated')

    if (isPost) {
      // Return JSON response for POST request from HTML page
      return res.status(200).json({
        success: true,
        sessionId: session_id,
        expiresIn: expiresIn,
        message: 'Databricks authentication successful'
      })
    }

    // Success page with auto-close and parent notification (for GET requests)
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Authentication Successful</title>
        <style>
          body { 
            font-family: Arial, sans-serif; 
            padding: 40px; 
            text-align: center; 
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            margin: 0;
          }
          .success { 
            background: rgba(255,255,255,0.1); 
            padding: 30px; 
            border-radius: 12px; 
            margin: 20px 0;
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255,255,255,0.2);
          }
          .checkmark { font-size: 48px; margin-bottom: 20px; }
          .button { 
            background: #28a745; 
            color: white; 
            padding: 12px 24px; 
            border: none; 
            border-radius: 6px; 
            cursor: pointer;
            font-size: 16px;
            margin-top: 20px;
          }
          .button:hover { background: #218838; }
          .countdown { margin-top: 15px; opacity: 0.8; }
        </style>
      </head>
      <body>
        <div class="success">
          <div class="checkmark">✅</div>
          <h2>Authentication Successful!</h2>
          <p>You are now connected to Databricks and can use the Telemetry Assistant.</p>
          <p><strong>Token expires in:</strong> ${Math.floor(expiresIn / 3600)} hours</p>
          <button class="button" onclick="window.close()">Close Window</button>
          <div class="countdown">This window will close automatically in <span id="countdown">3</span> seconds</div>
        </div>
        <script>
          // Notify parent window of successful authentication
          if (window.opener) {
            window.opener.postMessage({
              type: 'DATABRICKS_AUTH_SUCCESS',
              sessionId: '${session_id}',
              expiresIn: ${expiresIn},
              message: 'Databricks authentication successful'
            }, '*');
          }
          
          // Countdown timer
          let count = 3;
          const countdownEl = document.getElementById('countdown');
          const timer = setInterval(() => {
            count--;
            if (countdownEl) countdownEl.textContent = count.toString();
            if (count <= 0) {
              clearInterval(timer);
              window.close();
            }
          }, 1000);
        </script>
      </body>
      </html>
    `)

  } catch (error) {
    console.error('❌ OAuth2 callback processing failed:', error)
    
    if (isPost) {
      // Return JSON error response for POST request
      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Authentication processing failed'
      })
    }
    
    // Error page (for GET requests)
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Authentication Failed</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; text-align: center; }
          .error { color: #dc3545; background: #f8d7da; padding: 20px; border-radius: 8px; margin: 20px 0; }
          .button { background: #007bff; color: white; padding: 10px 20px; border: none; border-radius: 4px; cursor: pointer; }
        </style>
      </head>
      <body>
        <h2>❌ Authentication Failed</h2>
        <div class="error">
          <strong>Error:</strong> ${error instanceof Error ? error.message : 'Unknown error'}<br>
          <small>Please close this window and try authenticating again.</small>
        </div>
        <button class="button" onclick="window.close()">Close Window</button>
        <script>
          if (window.opener) {
            window.opener.postMessage({
              type: 'DATABRICKS_AUTH_ERROR',
              error: '${error instanceof Error ? error.message : 'Authentication processing failed'}'
            }, '*');
          }
          setTimeout(() => window.close(), 5000);
        </script>
      </body>
      </html>
    `)
  }
}
