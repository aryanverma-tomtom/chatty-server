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

import React, { useState } from 'react'
import { useTranslation } from 'next-i18next'
import { MCPServerConfig, MCPConnectionStatus } from '@/types/mcp'

interface Props {
  server: MCPServerConfig
  connectionStatus: MCPConnectionStatus
  onConnect: () => void
  onDisconnect: () => void
  onRemove: () => void
  isLoading: boolean
}

export const MCPServerItem: React.FC<Props> = ({
  server,
  connectionStatus,
  onConnect,
  onDisconnect,
  onRemove,
  isLoading
}) => {
  const { t } = useTranslation('common')
  const [showDetails, setShowDetails] = useState(false)

  const getStatusColor = (status: MCPConnectionStatus) => {
    switch (status) {
      case 'connected':
        return 'text-green-500'
      case 'connecting':
        return 'text-yellow-500'
      case 'error':
        return 'text-red-500'
      default:
        return 'text-gray-500'
    }
  }

  const getStatusIcon = (status: MCPConnectionStatus) => {
    switch (status) {
      case 'connected':
        return (
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
          </svg>
        )
      case 'connecting':
        return (
          <svg className="w-5 h-5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        )
      case 'error':
        return (
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
          </svg>
        )
      default:
        return (
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" />
          </svg>
        )
    }
  }

  const getStatusText = (status: MCPConnectionStatus) => {
    switch (status) {
      case 'connected':
        return t('Connected')
      case 'connecting':
        return t('Connecting...')
      case 'error':
        return t('Error')
      default:
        return t('Disconnected')
    }
  }

  return (
    <div className="border border-gray-200 dark:border-gray-600 rounded-lg p-4 bg-white dark:bg-[#2a2b32]">
      <div className="flex items-center justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex items-center space-x-3">
            <h3 className="text-lg font-medium text-gray-900 dark:text-white truncate">
              {server.name}
            </h3>
            <div className={`flex items-center space-x-1 ${getStatusColor(connectionStatus)}`}>
              {getStatusIcon(connectionStatus)}
              <span className="text-sm font-medium">
                {getStatusText(connectionStatus)}
              </span>
            </div>
          </div>
          <div className="mt-1 flex items-center space-x-4 text-sm text-gray-500 dark:text-gray-400">
            <span>{server.protocol.toUpperCase()}</span>
            <span className="truncate">{server.url}</span>
            {server.lastConnected && (
              <span>
                {t('Last connected')}: {server.lastConnected.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-2 ml-4">
          <button
            onClick={() => setShowDetails(!showDetails)}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 rounded-md"
            title={showDetails ? t('Hide details') : t('Show details')}
          >
            <svg 
              className={`w-5 h-5 transition-transform ${showDetails ? 'rotate-180' : ''}`} 
              fill="none" 
              stroke="currentColor" 
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {connectionStatus === 'connected' ? (
            <button
              onClick={onDisconnect}
              disabled={isLoading}
              className="px-3 py-1 bg-red-500 hover:bg-red-600 disabled:bg-red-300 text-white text-sm rounded-md font-medium transition-colors"
            >
              {t('Disconnect')}
            </button>
          ) : (
            <button
              onClick={onConnect}
              disabled={isLoading || connectionStatus === 'connecting'}
              className="px-3 py-1 bg-green-500 hover:bg-green-600 disabled:bg-green-300 text-white text-sm rounded-md font-medium transition-colors"
            >
              {connectionStatus === 'connecting' ? t('Connecting...') : t('Connect')}
            </button>
          )}

          <button
            onClick={onRemove}
            disabled={isLoading}
            className="p-2 text-red-400 hover:text-red-600 dark:hover:text-red-300 rounded-md disabled:opacity-50"
            title={t('Remove server')}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </div>

      {/* Expandable Details */}
      {showDetails && (
        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-600">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Tools */}
            <div>
              <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">
                {t('Available Tools')} ({server.tools?.length || 0})
              </h4>
              {server.tools && server.tools.length > 0 ? (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {server.tools.map((tool, index) => (
                    <div key={index} className="text-sm text-gray-600 dark:text-gray-400">
                      <span className="font-mono">{tool.name}</span>
                      {tool.description && (
                        <span className="ml-2 text-gray-500 dark:text-gray-500">
                          - {tool.description}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {connectionStatus === 'connected' ? t('No tools available') : t('Connect to see tools')}
                </p>
              )}
            </div>

            {/* Resources */}
            <div>
              <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">
                {t('Available Resources')} ({server.resources?.length || 0})
              </h4>
              {server.resources && server.resources.length > 0 ? (
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {server.resources.map((resource, index) => (
                    <div key={index} className="text-sm text-gray-600 dark:text-gray-400">
                      <span className="font-mono">{resource.name}</span>
                      {resource.description && (
                        <span className="ml-2 text-gray-500 dark:text-gray-500">
                          - {resource.description}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {connectionStatus === 'connected' ? t('No resources available') : t('Connect to see resources')}
                </p>
              )}
            </div>
          </div>

          {/* Connection Details */}
          <div className="mt-4">
            <h4 className="text-sm font-medium text-gray-900 dark:text-white mb-2">
              {t('Connection Details')}
            </h4>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-gray-500 dark:text-gray-400">{t('Protocol')}:</span>
                <span className="ml-2 text-gray-900 dark:text-white">{server.protocol}</span>
              </div>
              <div>
                <span className="text-gray-500 dark:text-gray-400">{t('URL')}:</span>
                <span className="ml-2 text-gray-900 dark:text-white font-mono break-all">{server.url}</span>
              </div>
              {server.headers && Object.keys(server.headers).length > 0 && (
                <div className="col-span-2">
                  <span className="text-gray-500 dark:text-gray-400">{t('Headers')}:</span>
                  <div className="ml-2 font-mono text-xs bg-gray-100 dark:bg-gray-700 p-2 rounded mt-1">
                    {JSON.stringify(server.headers, null, 2)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
