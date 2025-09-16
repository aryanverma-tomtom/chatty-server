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

import crypto from 'crypto'
import { DBSQLClient } from '@databricks/sql'

/**
 * Databricks OAuth2 Service
 * 
 * Replicates the OAuth2 flow that DBeaver uses for Databricks authentication,
 * but adapted for web browser context with popup windows.
 * 
 * Flow:
 * 1. Generate PKCE parameters (code_verifier, code_challenge)
 * 2. Build authorization URL with databricks-sql-jdbc client_id
 * 3. Open popup window for user authentication
 * 4. Handle callback with authorization code
 * 5. Exchange code for access token using PKCE
 * 6. Use token for Databricks SQL connections
 */

interface DatabricksAuthState {
  codeVerifier: string
  codeChallenge: string
  state: string
  redirectUri: string
  timestamp: number
}

interface TokenResponse {
  access_token: string
  refresh_token?: string
  expires_in: number
  token_type: string
  scope: string
}

export class DatabricksOAuthService {
  // Databricks configuration - matches DBeaver's JDBC settings
  private static readonly DATABRICKS_HOST = 'adb-3080967644036804.4.azuredatabricks.net'
  private static readonly DATABRICKS_ORG_ID = '3080967644036804'
  private static readonly HTTP_PATH = '/sql/protocolv1/o/3080967644036804/0107-111252-tdyf4ej3'
  private static readonly CLIENT_ID = 'databricks-sql-jdbc' // Same as DBeaver uses
  private static readonly SCOPES = 'sql offline_access' // SQL access with refresh tokens
  
  // Store auth states temporarily (in production, consider Redis/database)
  private static authStates = new Map<string, DatabricksAuthState>()
  
  // Store active tokens per session
  private static userTokens = new Map<string, TokenResponse>()

  /**
   * Generate PKCE (Proof Key for Code Exchange) parameters
   * This is required for OAuth2 security in public clients
   */
  private static generatePKCE(): { codeVerifier: string, codeChallenge: string } {
    // Generate cryptographically secure random code verifier
    const codeVerifier = crypto.randomBytes(32).toString('base64url')
    
    // Create SHA256 hash of code verifier for challenge
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url')
    
    return { codeVerifier, codeChallenge }
  }

  /**
   * Generate secure random state parameter for CSRF protection
   */
  private static generateState(): string {
    return crypto.randomBytes(32).toString('hex')
  }

  /**
   * Build the redirect URI for OAuth2 callback
   * Must match the registered redirect URI for databricks-sql-jdbc client
   */
  private static getRedirectUri(): string {
    return 'http://localhost:8020/databricks-callback.html'
    
  }

  /**
   * Initiate OAuth2 authentication flow
   * Returns authorization URL for popup window
   */
  static async initiateAuth(sessionId: string): Promise<{ authUrl: string, state: string }> {
    console.log(`Initiating Databricks OAuth2 flow for session: ${sessionId}`)
    
    // Generate PKCE parameters and state
    const { codeVerifier, codeChallenge } = this.generatePKCE()
    const state = this.generateState()
    const redirectUri = this.getRedirectUri()

    // Store auth state for callback validation
    this.authStates.set(sessionId, {
      codeVerifier,
      codeChallenge,
      state,
      redirectUri,
      timestamp: Date.now()
    })

    // Build OAuth2 authorization URL (exactly like DBeaver constructs it)
    const authParams = new URLSearchParams({
      response_type: 'code',
      client_id: this.CLIENT_ID,
      code_challenge: codeChallenge,
      redirect_uri: redirectUri,
      scope: this.SCOPES,
      code_challenge_method: 'S256',
      state: state
    })

    // This matches the URL pattern from your DBeaver example
    const authUrl = `https://${this.DATABRICKS_HOST}/oidc/oauth2/v2.0/authorize?${authParams.toString()}`

    console.log(`Generated auth URL for Databricks OAuth2: ${authUrl.substring(0, 100)}...`)
    
    return { authUrl, state }
  }

  /**
   * Handle OAuth2 callback and exchange authorization code for access token
   */
  static async handleCallback(
    sessionId: string, 
    code: string, 
    state: string
  ): Promise<{ accessToken: string, expiresIn: number }> {
    console.log(`Handling OAuth2 callback for session: ${sessionId}`)
    
    // Validate auth state
    const authState = this.authStates.get(sessionId)
    if (!authState) {
      throw new Error('Invalid session: auth state not found')
    }

    if (authState.state !== state) {
      throw new Error('Invalid state parameter: possible CSRF attack')
    }

    // Check if auth state is not too old (5 minutes max)
    if (Date.now() - authState.timestamp > 5 * 60 * 1000) {
      this.authStates.delete(sessionId)
      throw new Error('Auth state expired, please try again')
    }

    try {
      // Exchange authorization code for access token
      console.log('Exchanging authorization code for access token...')
      
      const tokenRequestBody = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.CLIENT_ID,
        code: code,
        redirect_uri: authState.redirectUri,
        code_verifier: authState.codeVerifier, // PKCE verification
      })

      const tokenResponse = await fetch(
        `https://${this.DATABRICKS_HOST}/oidc/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
          },
          body: tokenRequestBody,
        }
      )

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text()
        console.error('Token exchange failed:', errorText)
        throw new Error(`Token exchange failed: ${tokenResponse.status} ${errorText}`)
      }

      const tokens: TokenResponse = await tokenResponse.json()
      
      // Store tokens for this session
      this.userTokens.set(sessionId, tokens)
      
      // Clean up auth state
      this.authStates.delete(sessionId)
      
      console.log(`OAuth2 token exchange successful for session: ${sessionId}`)
      
      return {
        accessToken: tokens.access_token,
        expiresIn: tokens.expires_in
      }

    } catch (error) {
      // Clean up on error
      this.authStates.delete(sessionId)
      console.error('OAuth2 callback error:', error)
      throw error
    }
  }

  /**
   * Get stored access token for a session
   */
  static getAccessToken(sessionId: string): string | null {
    const tokens = this.userTokens.get(sessionId)
    return tokens?.access_token || null
  }

  /**
   * Test Databricks connection with access token
   * This validates that the token works for SQL operations
   */
  static async testConnection(accessToken: string): Promise<boolean> {
    console.log('Testing Databricks connection with OAuth2 token...')
    
    let client: DBSQLClient | null = null
    let session: any = null

    try {
      // Create Databricks SQL client with OAuth2 token
      client = new DBSQLClient({
        serverHostname: this.DATABRICKS_HOST,
        httpPath: this.HTTP_PATH,
        accessToken: accessToken,
      })

      // Test connection by opening a session
      session = await client.openSession()
      
      console.log('✅ Databricks connection test successful')
      return true

    } catch (error) {
      console.error('❌ Databricks connection test failed:', error)
      return false

    } finally {
      // Clean up test connection
      try {
        if (session) await session.close()
        if (client) await client.close()
      } catch (cleanupError) {
        console.warn('Warning: cleanup error during connection test:', cleanupError)
      }
    }
  }

  /**
   * Clear stored tokens for a session (logout)
   */
  static clearSession(sessionId: string): void {
    this.userTokens.delete(sessionId)
    this.authStates.delete(sessionId)
    console.log(`Cleared OAuth2 session: ${sessionId}`)
  }

  /**
   * Clean up expired auth states (should be called periodically)
   */
  static cleanupExpiredStates(): void {
    const now = Date.now()
    const maxAge = 5 * 60 * 1000 // 5 minutes
    
    for (const [sessionId, authState] of this.authStates.entries()) {
      if (now - authState.timestamp > maxAge) {
        this.authStates.delete(sessionId)
        console.log(`Cleaned up expired auth state for session: ${sessionId}`)
      }
    }
  }

  /**
   * Get current authentication status
   */
  static getAuthStatus(sessionId: string): {
    isAuthenticated: boolean
    hasValidToken: boolean
    tokenExpiry?: number
  } {
    const tokens = this.userTokens.get(sessionId)
    
    return {
      isAuthenticated: !!tokens,
      hasValidToken: !!tokens?.access_token,
      tokenExpiry: tokens ? Date.now() + (tokens.expires_in * 1000) : undefined
    }
  }
}

// Cleanup expired states every 10 minutes
if (typeof global !== 'undefined') {
  setInterval(() => {
    DatabricksOAuthService.cleanupExpiredStates()
  }, 10 * 60 * 1000)
}
