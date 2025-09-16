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

import { useState, useCallback, useEffect } from 'react'
import { v4 as uuidv4 } from 'uuid'

/**
 * React hook for managing Databricks OAuth2 authentication
 * 
 * Provides:
 * - Authentication state management
 * - Popup-based OAuth2 flow (like DBeaver)
 * - Session token storage
 * - Connection status tracking
 */

interface DatabricksAuthState {
  isAuthenticated: boolean
  isAuthenticating: boolean
  sessionId: string | null
  tokenExpiresAt: number | null
  error: string | null
}

interface AuthResult {
  sessionId: string
  expiresIn: number
  message: string
}

export const useDatabricksAuth = () => {
  const [authState, setAuthState] = useState<DatabricksAuthState>({
    isAuthenticated: false,
    isAuthenticating: false,
    sessionId: null,
    tokenExpiresAt: null,
    error: null
  })

  // Generate or retrieve session ID
  const getSessionId = useCallback(() => {
    if (authState.sessionId) return authState.sessionId
    
    // Try to get from localStorage first
    const stored = localStorage.getItem('databricks-session-id')
    if (stored) return stored
    
    // Generate new session ID
    const newSessionId = uuidv4()
    localStorage.setItem('databricks-session-id', newSessionId)
    return newSessionId
  }, [authState.sessionId])

  // Check if token is expired
  const isTokenExpired = useCallback(() => {
    if (!authState.tokenExpiresAt) return true
    return Date.now() >= authState.tokenExpiresAt
  }, [authState.tokenExpiresAt])

  // Clear authentication state
  const clearAuth = useCallback(() => {
    localStorage.removeItem('databricks-session-id')
    localStorage.removeItem('databricks-token-expires')
    setAuthState({
      isAuthenticated: false,
      isAuthenticating: false,
      sessionId: null,
      tokenExpiresAt: null,
      error: null
    })
  }, [])

  // Initiate OAuth2 authentication flow
  const authenticate = useCallback(async (): Promise<void> => {
    if (authState.isAuthenticating) {
      console.log('Authentication already in progress...')
      return
    }

    // Check if we already have a valid token
    if (authState.isAuthenticated && !isTokenExpired()) {
      console.log('Already authenticated with valid token')
      return
    }

    setAuthState(prev => ({ 
      ...prev, 
      isAuthenticating: true, 
      error: null 
    }))

    try {
      const sessionId = getSessionId()
      console.log(`🔐 Starting Databricks OAuth2 authentication for session: ${sessionId}`)

      // Get authorization URL from server
      const response = await fetch('/api/auth/databricks/initiate', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-session-id': sessionId
        },
        body: JSON.stringify({ sessionId })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.message || 'Failed to initiate authentication')
      }

      const { authUrl, sessionId: returnedSessionId } = await response.json()
      
      console.log('🌐 Opening authentication popup...')

      // Open popup for authentication (like DBeaver does)
      const popup = window.open(
        authUrl, 
        'databricks-auth',
        'width=500,height=700,scrollbars=yes,resizable=yes,status=yes,location=yes'
      )

      if (!popup) {
        throw new Error('Popup blocked. Please allow popups for this site and try again.')
      }

      // Wait for authentication result
      return new Promise<void>((resolve, reject) => {
        const handleMessage = (event: MessageEvent) => {
          // Security: verify origin if needed
          console.log('📨 Received message from popup:', event.data)

          if (event.data.type === 'DATABRICKS_AUTH_SUCCESS') {
            const result: AuthResult = event.data
            const expiresAt = Date.now() + (result.expiresIn * 1000)
            
            // Store token expiry
            localStorage.setItem('databricks-token-expires', expiresAt.toString())
            
            setAuthState(prev => ({
              ...prev,
              isAuthenticated: true,
              isAuthenticating: false,
              sessionId: result.sessionId,
              tokenExpiresAt: expiresAt,
              error: null
            }))
            
            window.removeEventListener('message', handleMessage)
            console.log('✅ Authentication successful!')
            resolve()

          } else if (event.data.type === 'DATABRICKS_AUTH_ERROR') {
            const errorMessage = event.data.error || 'Authentication failed'
            
            setAuthState(prev => ({
              ...prev,
              isAuthenticating: false,
              error: errorMessage
            }))
            
            window.removeEventListener('message', handleMessage)
            console.error('❌ Authentication failed:', errorMessage)
            reject(new Error(errorMessage))
          }
        }

        window.addEventListener('message', handleMessage)

        // Handle popup closed manually (user cancellation)
        const checkClosed = setInterval(() => {
          if (popup.closed) {
            clearInterval(checkClosed)
            setAuthState(prev => ({
              ...prev,
              isAuthenticating: false,
              error: 'Authentication cancelled by user'
            }))
            window.removeEventListener('message', handleMessage)
            reject(new Error('Authentication cancelled'))
          }
        }, 1000)
      })

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Authentication failed'
      
      setAuthState(prev => ({
        ...prev,
        isAuthenticating: false,
        error: errorMessage
      }))
      
      console.error('❌ Authentication error:', error)
      throw error
    }
  }, [authState.isAuthenticating, authState.isAuthenticated, isTokenExpired, getSessionId])

  // Initialize auth state from localStorage on mount
  useEffect(() => {
    const sessionId = localStorage.getItem('databricks-session-id')
    const tokenExpires = localStorage.getItem('databricks-token-expires')
    
    if (sessionId && tokenExpires) {
      const expiresAt = parseInt(tokenExpires, 10)
      const isExpired = Date.now() >= expiresAt
      
      setAuthState(prev => ({
        ...prev,
        sessionId,
        tokenExpiresAt: expiresAt,
        isAuthenticated: !isExpired
      }))
      
      if (isExpired) {
        console.log('🕒 Stored token has expired')
        clearAuth()
      } else {
        console.log('✅ Restored authentication state from localStorage')
      }
    }
  }, [clearAuth])

  return {
    // State
    isAuthenticated: authState.isAuthenticated,
    isAuthenticating: authState.isAuthenticating,
    sessionId: authState.sessionId,
    error: authState.error,
    tokenExpiresAt: authState.tokenExpiresAt,
    
    // Computed
    isTokenExpired: isTokenExpired(),
    timeUntilExpiry: authState.tokenExpiresAt ? 
      Math.max(0, authState.tokenExpiresAt - Date.now()) : 0,
    
    // Actions
    authenticate,
    clearAuth,
    
    // Utilities
    getSessionId
  }
}
