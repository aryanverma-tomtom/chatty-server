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

import React from 'react'
import { useDatabricksAuth } from '@/hooks/useDatabricksAuth'

interface DatabricksAuthButtonProps {
  onAuthSuccess?: () => void
  onAuthError?: (error: string) => void
  className?: string
}

/**
 * Databricks Authentication Button Component
 * 
 * Displays connection status and handles OAuth2 authentication flow
 * Similar to DBeaver's "Test Connection" functionality
 */
export const DatabricksAuthButton: React.FC<DatabricksAuthButtonProps> = ({
  onAuthSuccess,
  onAuthError,
  className = ""
}) => {
  const {
    isAuthenticated,
    isAuthenticating,
    error,
    timeUntilExpiry,
    authenticate,
    clearAuth
  } = useDatabricksAuth()

  const handleAuthenticate = async () => {
    try {
      await authenticate()
      onAuthSuccess?.()
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Authentication failed'
      onAuthError?.(errorMessage)
    }
  }

  const formatTimeUntilExpiry = (ms: number): string => {
    if (ms <= 0) return 'Expired'
    
    const hours = Math.floor(ms / (1000 * 60 * 60))
    const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60))
    
    if (hours > 0) {
      return `${hours}h ${minutes}m`
    } else if (minutes > 0) {
      return `${minutes}m`
    } else {
      return '<1m'
    }
  }

  if (isAuthenticated) {
    return (
      <div className={`flex flex-col space-y-2 ${className}`}>
        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-2 text-green-600 dark:text-green-400">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
            <span className="text-sm font-medium">Connected to Databricks</span>
          </div>
          <button
            onClick={clearAuth}
            className="text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 underline"
          >
            Disconnect
          </button>
        </div>
        
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Token expires in: {formatTimeUntilExpiry(timeUntilExpiry)}
        </div>
      </div>
    )
  }

  return (
    <div className={`flex flex-col space-y-2 ${className}`}>
      <button
        onClick={handleAuthenticate}
        disabled={isAuthenticating}
        className={`
          flex items-center justify-center space-x-2 px-4 py-2 rounded-lg font-medium transition-all duration-200
          ${isAuthenticating
            ? 'bg-blue-400 dark:bg-blue-600 cursor-not-allowed'
            : 'bg-blue-500 hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer'
          }
          text-white shadow-sm hover:shadow-md
        `}
      >
        {isAuthenticating ? (
          <>
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
            <span>Authenticating...</span>
          </>
        ) : (
          <>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <span>Connect to Databricks</span>
          </>
        )}
      </button>

      {error && (
        <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 p-2 rounded border border-red-200 dark:border-red-800">
          <div className="font-medium">Authentication Error:</div>
          <div>{error}</div>
        </div>
      )}

      <div className="text-xs text-gray-500 dark:text-gray-400">
        <div>Click to authenticate with your company account</div>
        <div className="mt-1">• A popup window will open for login</div>
        <div>• Sign in with Microsoft Entra ID</div>
        <div>• Grant permissions for SQL access</div>
      </div>
    </div>
  )
}
