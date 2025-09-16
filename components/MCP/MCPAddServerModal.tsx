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
import { MCPServerConfig } from '@/types/mcp'

interface Props {
  isOpen: boolean
  onClose: () => void
  onAdd: (server: Omit<MCPServerConfig, 'id' | 'isConnected'>) => void
  isLoading: boolean
}

export const MCPAddServerModal: React.FC<Props> = ({ isOpen, onClose, onAdd, isLoading }) => {
  const { t } = useTranslation('common')
  const [formData, setFormData] = useState({
    name: '',
    url: '',
    protocol: 'websocket' as 'websocket' | 'http' | 'stdio',
    apiKey: '',
    headers: ''
  })
  const [errors, setErrors] = useState<Record<string, string>>({})

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    
    // Validation
    const newErrors: Record<string, string> = {}
    
    if (!formData.name.trim()) {
      newErrors.name = t('Name is required')
    }
    
    if (!formData.url.trim()) {
      newErrors.url = t('URL is required')
    } else {
      // Basic URL validation
      try {
        new URL(formData.url)
      } catch {
        newErrors.url = t('Invalid URL format')
      }
    }
    
    // Parse headers if provided
    let parsedHeaders: Record<string, string> = {}
    if (formData.headers.trim()) {
      try {
        parsedHeaders = JSON.parse(formData.headers)
        if (typeof parsedHeaders !== 'object' || Array.isArray(parsedHeaders)) {
          newErrors.headers = t('Headers must be a valid JSON object')
        }
      } catch {
        newErrors.headers = t('Invalid JSON format for headers')
      }
    }
    
    setErrors(newErrors)
    
    if (Object.keys(newErrors).length === 0) {
      const serverConfig: Omit<MCPServerConfig, 'id' | 'isConnected'> = {
        name: formData.name.trim(),
        url: formData.url.trim(),
        protocol: formData.protocol,
        apiKey: formData.apiKey.trim() || undefined,
        headers: Object.keys(parsedHeaders).length > 0 ? parsedHeaders : undefined
      }
      
      onAdd(serverConfig)
    }
  }

  const handleClose = () => {
    if (!isLoading) {
      setFormData({
        name: '',
        url: '',
        protocol: 'websocket',
        apiKey: '',
        headers: ''
      })
      setErrors({})
      onClose()
    }
  }

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }))
    // Clear error when user starts typing
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }))
    }
  }

  const exampleConfigs = {
    websocket: {
      name: 'My WebSocket Server',
      url: 'ws://localhost:3001/mcp',
      protocol: 'websocket'
    },
    http: {
      name: 'My HTTP Server',
      url: 'http://localhost:3001/mcp',
      protocol: 'http'
    }
  }

  const loadExample = (type: 'websocket' | 'http') => {
    const example = exampleConfigs[type]
    setFormData(prev => ({
      ...prev,
      ...example,
      protocol: type
    }))
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="bg-white dark:bg-[#343541] rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-600">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            {t('Add MCP Server')}
          </h3>
          <button
            onClick={handleClose}
            disabled={isLoading}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-50"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[70vh]">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Name */}
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('Server Name')} *
              </label>
              <input
                type="text"
                id="name"
                value={formData.name}
                onChange={(e) => handleInputChange('name', e.target.value)}
                className={`w-full px-3 py-2 border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-[#2a2b32] dark:text-white ${
                  errors.name
                    ? 'border-red-500 dark:border-red-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}
                placeholder={t('Enter a descriptive name for this server')}
                disabled={isLoading}
              />
              {errors.name && (
                <p className="mt-1 text-sm text-red-500">{errors.name}</p>
              )}
            </div>

            {/* Protocol */}
            <div>
              <label htmlFor="protocol" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('Protocol')} *
              </label>
              <select
                id="protocol"
                value={formData.protocol}
                onChange={(e) => handleInputChange('protocol', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-[#2a2b32] dark:text-white"
                disabled={isLoading}
              >
                <option value="websocket">WebSocket</option>
                <option value="http">HTTP</option>
                <option value="stdio">STDIO</option>
              </select>
            </div>

            {/* URL */}
            <div>
              <label htmlFor="url" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('Server URL')} *
              </label>
              <input
                type="url"
                id="url"
                value={formData.url}
                onChange={(e) => handleInputChange('url', e.target.value)}
                className={`w-full px-3 py-2 border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-[#2a2b32] dark:text-white ${
                  errors.url
                    ? 'border-red-500 dark:border-red-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}
                placeholder={
                  formData.protocol === 'websocket'
                    ? 'ws://localhost:3001/mcp'
                    : formData.protocol === 'http'
                    ? 'http://localhost:3001/mcp'
                    : 'stdio://path/to/server'
                }
                disabled={isLoading}
              />
              {errors.url && (
                <p className="mt-1 text-sm text-red-500">{errors.url}</p>
              )}
            </div>

            {/* API Key (optional) */}
            <div>
              <label htmlFor="apiKey" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('API Key')} ({t('optional')})
              </label>
              <input
                type="password"
                id="apiKey"
                value={formData.apiKey}
                onChange={(e) => handleInputChange('apiKey', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-[#2a2b32] dark:text-white"
                placeholder={t('Enter API key if required')}
                disabled={isLoading}
              />
            </div>

            {/* Headers (optional) */}
            <div>
              <label htmlFor="headers" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t('Custom Headers')} ({t('optional')})
              </label>
              <textarea
                id="headers"
                value={formData.headers}
                onChange={(e) => handleInputChange('headers', e.target.value)}
                rows={3}
                className={`w-full px-3 py-2 border rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-[#2a2b32] dark:text-white font-mono text-sm ${
                  errors.headers
                    ? 'border-red-500 dark:border-red-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}
                placeholder='{"Authorization": "Bearer token", "Custom-Header": "value"}'
                disabled={isLoading}
              />
              {errors.headers && (
                <p className="mt-1 text-sm text-red-500">{errors.headers}</p>
              )}
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {t('JSON format for custom HTTP headers')}
              </p>
            </div>

            {/* Example Buttons */}
            <div className="flex space-x-2">
              <button
                type="button"
                onClick={() => loadExample('websocket')}
                disabled={isLoading}
                className="px-3 py-1 text-xs bg-gray-100 hover:bg-gray-200 dark:bg-gray-600 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded transition-colors disabled:opacity-50"
              >
                {t('WebSocket Example')}
              </button>
              <button
                type="button"
                onClick={() => loadExample('http')}
                disabled={isLoading}
                className="px-3 py-1 text-xs bg-gray-100 hover:bg-gray-200 dark:bg-gray-600 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-300 rounded transition-colors disabled:opacity-50"
              >
                {t('HTTP Example')}
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="flex justify-end space-x-3 p-6 border-t border-gray-200 dark:border-gray-600">
          <button
            type="button"
            onClick={handleClose}
            disabled={isLoading}
            className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-600 rounded-md font-medium transition-colors disabled:opacity-50"
          >
            {t('Cancel')}
          </button>
          <button
            type="submit"
            onClick={handleSubmit}
            disabled={isLoading}
            className="px-4 py-2 bg-blue-500 hover:bg-blue-600 disabled:bg-blue-300 text-white rounded-md font-medium transition-colors flex items-center"
          >
            {isLoading && (
              <svg className="w-4 h-4 mr-2 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            )}
            {isLoading ? t('Adding...') : t('Add Server')}
          </button>
        </div>
      </div>
    </div>
  )
}
