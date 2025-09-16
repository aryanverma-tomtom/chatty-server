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

import React, { useState, useEffect } from 'react'
import { useTranslation } from 'next-i18next'
import { MCPServerConfig, MCPConnectionEvent, MCPConnectionStatus } from '@/types/mcp'
import { mcpClient } from '@/services/mcpClientService'
import { MCPServerItem } from './MCPServerItem'
import { MCPAddServerModal } from './MCPAddServerModal'

interface Props {
  isOpen: boolean
  onClose: () => void
}

export const MCPServerManager: React.FC<Props> = ({ isOpen, onClose }) => {
  const { t } = useTranslation('common')
  const [servers, setServers] = useState<MCPServerConfig[]>([])
  const [connectionStatuses, setConnectionStatuses] = useState<Map<string, MCPConnectionStatus>>(new Map())
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  // Load servers on component mount
  useEffect(() => {
    loadServers()
  }, [])

  // Set up connection event listener
  useEffect(() => {
    const handleConnectionEvent = (event: MCPConnectionEvent) => {
      setConnectionStatuses(prev => new Map(prev.set(event.serverId, event.status)))
    }

    mcpClient.addEventListener(handleConnectionEvent)
    return () => mcpClient.removeEventListener(handleConnectionEvent)
  }, [])

  const loadServers = () => {
    const serverList = mcpClient.getServers()
    setServers(serverList)
    
    // Initialize connection statuses
    const statuses = new Map<string, MCPConnectionStatus>()
    serverList.forEach(server => {
      statuses.set(server.id, server.isConnected ? 'connected' : 'disconnected')
    })
    setConnectionStatuses(statuses)
  }

  const handleAddServer = async (serverConfig: Omit<MCPServerConfig, 'id' | 'isConnected'>) => {
    setIsLoading(true)
    try {
      await mcpClient.addServer(serverConfig)
      loadServers()
      setIsAddModalOpen(false)
    } catch (error) {
      console.error('Failed to add server:', error)
      // TODO: Show error toast
    } finally {
      setIsLoading(false)
    }
  }

  const handleRemoveServer = async (serverId: string) => {
    if (!confirm('Are you sure you want to remove this server?')) {
      return
    }

    setIsLoading(true)
    try {
      await mcpClient.removeServer(serverId)
      loadServers()
    } catch (error) {
      console.error('Failed to remove server:', error)
      // TODO: Show error toast
    } finally {
      setIsLoading(false)
    }
  }

  const handleConnectServer = async (serverId: string) => {
    setIsLoading(true)
    try {
      await mcpClient.connectToServer(serverId)
      loadServers()
    } catch (error) {
      console.error('Failed to connect to server:', error)
      // TODO: Show error toast
    } finally {
      setIsLoading(false)
    }
  }

  const handleDisconnectServer = async (serverId: string) => {
    setIsLoading(true)
    try {
      await mcpClient.disconnectFromServer(serverId)
      loadServers()
    } catch (error) {
      console.error('Failed to disconnect from server:', error)
      // TODO: Show error toast
    } finally {
      setIsLoading(false)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="bg-white dark:bg-[#343541] rounded-lg shadow-xl w-full max-w-4xl max-h-[80vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-600">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            {t('MCP Server Manager')}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[60vh]">
          {/* Add Server Button */}
          <div className="mb-6">
            <button
              onClick={() => setIsAddModalOpen(true)}
              disabled={isLoading}
              className="flex items-center px-4 py-2 bg-blue-500 hover:bg-blue-600 disabled:bg-blue-300 text-white rounded-md font-medium transition-colors"
            >
              <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
              </svg>
              {t('Add MCP Server')}
            </button>
          </div>

          {/* Server List */}
          <div className="space-y-4">
            {servers.length === 0 ? (
              <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                <svg className="w-16 h-16 mx-auto mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2" />
                </svg>
                <p className="text-lg font-medium mb-2">{t('No MCP servers configured')}</p>
                <p>{t('Add your first MCP server to get started')}</p>
              </div>
            ) : (
              servers.map(server => (
                <MCPServerItem
                  key={server.id}
                  server={server}
                  connectionStatus={connectionStatuses.get(server.id) || 'disconnected'}
                  onConnect={() => handleConnectServer(server.id)}
                  onDisconnect={() => handleDisconnectServer(server.id)}
                  onRemove={() => handleRemoveServer(server.id)}
                  isLoading={isLoading}
                />
              ))
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end p-6 border-t border-gray-200 dark:border-gray-600">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-md font-medium transition-colors"
          >
            {t('Close')}
          </button>
        </div>
      </div>

      {/* Add Server Modal */}
      <MCPAddServerModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={handleAddServer}
        isLoading={isLoading}
      />
    </div>
  )
}
