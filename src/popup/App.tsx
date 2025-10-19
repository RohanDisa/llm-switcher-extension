import React, { useState, useEffect } from 'react';
import { Brain, Settings, Download, Copy, Loader2, DollarSign, ArrowLeft } from 'lucide-react';
import { ChatSummary, ExtensionSettings, LLMPlatform } from '../types';
import { PLATFORM_CONFIGS } from '../config/platforms';
import { SummarizationService, CostEstimation } from '../services/summarization';

const App: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<'main' | 'settings'>('main');
  const [isLoading, setIsLoading] = useState(false);
  const [currentPlatform, setCurrentPlatform] = useState<LLMPlatform | null>(null);
  const [summary, setSummary] = useState<ChatSummary | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>({
    defaultAPI: 'openai',
    openaiApiKey: '',
    groqApiKey: '',
    autoDetectPlatform: true
  });
  const [error, setError] = useState<string | null>(null);
  const [showCostEstimation, setShowCostEstimation] = useState(false);
  const [costEstimation, setCostEstimation] = useState<CostEstimation | null>(null);
  const [includeRecentConversations, setIncludeRecentConversations] = useState<number>(0);

  useEffect(() => {
    initializeApp();
  }, []);

  useEffect(() => {
    // Listen for platform change messages from background script
    const handleMessage = (message: any) => {
      if (message.action === 'platformChanged') {
        setCurrentPlatform(message.platform);
      }
    };

    chrome.runtime.onMessage.addListener(handleMessage);

    // Cleanup listener on unmount
    return () => {
      chrome.runtime.onMessage.removeListener(handleMessage);
    };
  }, []);

  const initializeApp = async () => {
    try {
      // Get current settings
      const response = await chrome.runtime.sendMessage({ action: 'getSettings' });
      if (response.success) {
        setSettings(response.settings);
      }

      // Get current platform
      await refreshPlatform();
    } catch (error) {
      setError('Failed to initialize extension. Please refresh the page and try again.');
    }
  };

  const refreshPlatform = async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        try {
          const currentUrl = tabs[0].url;
          if (currentUrl && (
            currentUrl.includes('chat.openai.com') || 
            currentUrl.includes('chatgpt.com') ||
            currentUrl.includes('claude.ai') || 
            currentUrl.includes('anthropic.com') ||
            currentUrl.includes('gemini.google.com') ||
            currentUrl.includes('bard.google.com')
          )) {
            // First try to communicate with existing content script
            let platformResponse;
            try {
              platformResponse = await Promise.race([
                chrome.tabs.sendMessage(tabs[0].id, { action: 'getPlatform' }),
                new Promise((_, reject) => 
                  setTimeout(() => reject(new Error('Timeout')), 3000)
                )
              ]);
            } catch (error) {
              // If content script doesn't exist, inject it
              try {
                await chrome.scripting.executeScript({
                  target: { tabId: tabs[0].id },
                  files: ['content.js']
                });
                // Wait for content script to initialize
                await new Promise(resolve => setTimeout(resolve, 1000));
                
                // Try again after injection
                platformResponse = await Promise.race([
                  chrome.tabs.sendMessage(tabs[0].id, { action: 'getPlatform' }),
                  new Promise((_, reject) => 
                    setTimeout(() => reject(new Error('Timeout')), 3000)
                  )
                ]);
              } catch (injectError) {
                throw error; // Re-throw original error
              }
            }
            
            if (platformResponse?.platform) {
              setCurrentPlatform(platformResponse.platform);
            } else {
              setCurrentPlatform(null);
            }
          } else {
            setCurrentPlatform(null);
          }
        } catch (error) {
          setCurrentPlatform(null);
        }
      }
    } catch (error) {
      console.error('LLM Switcher: Failed to refresh platform:', error);
    }
  };

  const handleSummarizeAndSwitch = async () => {
    setIsLoading(true);
    setError(null);

    try {
      // Get current tab
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs[0]?.id) {
        throw new Error('No active tab found');
      }

      // Extract chat content
      const extractResponse = await chrome.tabs.sendMessage(tabs[0].id, { action: 'extractChat' });
      if (!extractResponse.success) {
        throw new Error(extractResponse.error || 'Failed to extract chat content');
      }

      // Create summarization service and estimate costs
      const summarizationService = new SummarizationService(settings);
      const estimation = summarizationService.estimateCost(extractResponse.data.messages, includeRecentConversations);
      setCostEstimation(estimation);
      setShowCostEstimation(true);

    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unknown error occurred');
      setIsLoading(false);
    }
  };

  const handleConfirmSummarization = async () => {
    setIsLoading(true);
    setError(null);
    setShowCostEstimation(false);

    try {
      // Get current tab
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tabs[0]?.id) {
        throw new Error('No active tab found');
      }

      // Extract chat content
      const extractResponse = await chrome.tabs.sendMessage(tabs[0].id, { action: 'extractChat' });
      if (!extractResponse.success) {
        throw new Error(extractResponse.error || 'Failed to extract chat content');
      }

      // Create summarization service
      const summarizationService = new SummarizationService(settings);

      // Generate summary
      const chatSummary = await summarizationService.summarizeChat(
        extractResponse.data.messages,
        extractResponse.data.platform,
        extractResponse.data.attachmentsUsed,
        includeRecentConversations
      );

      setSummary(chatSummary);

      // Save summary
      await chrome.runtime.sendMessage({ 
        action: 'saveSummary', 
        summary: chatSummary 
      });

    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unknown error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelSummarization = () => {
    setShowCostEstimation(false);
    setCostEstimation(null);
    setIsLoading(false);
  };


  const handleCopySummary = async () => {
    if (!summary) return;

    try {
      const summaryText = formatSummaryForClipboard(summary);
      
      // Create a temporary textarea element to copy text
      const textarea = document.createElement('textarea');
      textarea.value = summaryText;
      textarea.style.position = 'fixed';
      textarea.style.left = '-999999px';
      textarea.style.top = '-999999px';
      document.body.appendChild(textarea);
      
      // Select and copy the text
      textarea.focus();
      textarea.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(textarea);
      
      if (successful) {
        // Show success feedback
        const copyButton = document.querySelector('[data-copy-button]') as HTMLButtonElement;
        if (copyButton) {
          const originalText = copyButton.textContent;
          copyButton.textContent = 'Copied!';
          setTimeout(() => {
            copyButton.textContent = originalText;
          }, 2000);
        }
      } else {
        throw new Error('Copy command failed');
      }
    } catch (error) {
      setError('Failed to copy to clipboard. Please try selecting and copying manually.');
    }
  };

  const handleDownloadSummary = () => {
    if (!summary) return;

    const summaryText = formatSummaryForClipboard(summary);
    const blob = new Blob([summaryText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `llm-summary-${summary.timestamp.split('T')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatSummaryForClipboard = (summary: ChatSummary): string => {
    let result = `Topic: ${summary.topic}

Overall Summary:
${summary.summary}

User Questions: ${summary.userQuestions}

LLM Answers Provided:
${summary.llmSolutions}`;

    if (summary.recentConversations) {
      result += `\n\nRecent Conversations:
${summary.recentConversations}`;
    }

    result += `\n\n${summary.attachmentsUsed ? 'Note: This conversation contained attachments. Please re-upload or describe them if needed.\n' : ''}---
Generated by LLM Switcher
Original Platform: ${PLATFORM_CONFIGS[summary.platform].name}
Timestamp: ${new Date(summary.timestamp).toLocaleString()}`;

    return result;
  };

  const updateSettings = async (newSettings: ExtensionSettings) => {
    setSettings(newSettings);
    await chrome.runtime.sendMessage({
      action: 'updateSettings',
      settings: newSettings
    });
  };

  return (
    <div className="w-full h-full bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Brain className="w-6 h-6 text-primary-600" />
            <h1 className="text-lg font-semibold text-gray-900">LLM Switcher</h1>
          </div>
          <button
            onClick={() => setCurrentTab(currentTab === 'main' ? 'settings' : 'main')}
            className="p-2 text-gray-500 hover:text-gray-700 transition-colors"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        {currentTab === 'main' ? (
          <MainTab
            currentPlatform={currentPlatform}
            summary={summary}
            isLoading={isLoading}
            error={error}
            onSummarizeAndSwitch={handleSummarizeAndSwitch}
            onCopySummary={handleCopySummary}
            onDownloadSummary={handleDownloadSummary}
            includeRecentConversations={includeRecentConversations}
            onIncludeRecentConversationsChange={setIncludeRecentConversations}
          />
        ) : (
          <SettingsTab
            settings={settings}
            onUpdateSettings={updateSettings}
            onBack={() => setCurrentTab('main')}
          />
        )}
      </div>

      {/* Cost Estimation Modal */}
      {showCostEstimation && costEstimation && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
                   <div className="flex items-center space-x-2 mb-4">
                     <DollarSign className="w-6 h-6 text-primary-600" />
                     <h3 className="text-lg font-semibold text-gray-900">API Usage</h3>
                   </div>
            
            <div className="space-y-3 mb-6">
              <div className="bg-gray-50 rounded-lg p-4">
                <div className="space-y-3 text-sm">
                  <div>
                    <span className="text-gray-500">API Provider:</span>
                    <p className="font-medium">{costEstimation.apiProvider}</p>
                  </div>
                         <div>
                           <span className="text-gray-500">API Calls:</span>
                           <p className="font-medium">{costEstimation.estimatedCalls}</p>
                         </div>
                </div>
              </div>
              
            </div>
            
            <div className="flex space-x-3">
              <button
                onClick={handleConfirmSummarization}
                className="flex-1 bg-primary-600 text-white py-2 px-4 rounded-lg font-medium hover:bg-primary-700 transition-colors"
              >
                Yes, Proceed
              </button>
              <button
                onClick={handleCancelSummarization}
                className="flex-1 bg-gray-200 text-gray-800 py-2 px-4 rounded-lg font-medium hover:bg-gray-300 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface MainTabProps {
  currentPlatform: LLMPlatform | null;
  summary: ChatSummary | null;
  isLoading: boolean;
  error: string | null;
  onSummarizeAndSwitch: () => void;
  onCopySummary: () => void;
  onDownloadSummary: () => void;
  includeRecentConversations: number;
  onIncludeRecentConversationsChange: (count: number) => void;
}

const MainTab: React.FC<MainTabProps> = ({
  currentPlatform,
  summary,
  isLoading,
  error,
  onSummarizeAndSwitch,
  onCopySummary,
  onDownloadSummary,
  includeRecentConversations,
  onIncludeRecentConversationsChange,
}) => {
  const [settings, setSettings] = useState<ExtensionSettings>({
    defaultAPI: 'openai',
    openaiApiKey: '',
    groqApiKey: '',
    autoDetectPlatform: true
  });


  useEffect(() => {
    // Get current settings
    chrome.runtime.sendMessage({ action: 'getSettings' }).then((response) => {
      if (response.success) {
        setSettings(response.settings);
      }
    });
  }, []);


  return (
    <div className="space-y-4">
      {/* Current Platform Status */}
      <div className="bg-white rounded-lg border border-gray-200 p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-medium text-gray-900">Current Platform</h2>
        </div>
        {currentPlatform ? (
          <div className="flex items-center space-x-2">
            <div className="w-3 h-3 bg-green-500 rounded-full"></div>
            <span className="text-sm text-gray-700">
              {PLATFORM_CONFIGS[currentPlatform].name}
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center space-x-2">
              <div className="w-3 h-3 bg-gray-400 rounded-full"></div>
              <span className="text-sm text-gray-500">Platform not detected</span>
            </div>
            <div className="text-xs text-gray-400">
              If you're on ChatGPT, Claude, or Gemini, try the refresh button above
            </div>
          </div>
        )}
      </div>

      {/* API Status */}
      <div className="bg-white rounded-lg border border-gray-200 p-4">
        <h2 className="text-sm font-medium text-gray-900 mb-2">Summarization API</h2>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className={`w-3 h-3 rounded-full ${
              (settings.defaultAPI === 'openai' && settings.openaiApiKey) || 
              (settings.defaultAPI === 'groq' && settings.groqApiKey) 
                ? 'bg-green-500' 
                : 'bg-red-500'
            }`}></div>
            <span className="text-sm text-gray-700">
              {settings.defaultAPI === 'openai' ? 'OpenAI API' : 'Groq API'}
            </span>
            {settings.defaultAPI === 'openai' && settings.openaiApiKey && (
              <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">Active</span>
            )}
            {settings.defaultAPI === 'groq' && settings.groqApiKey && (
              <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">Active</span>
            )}
            {((settings.defaultAPI === 'openai' && !settings.openaiApiKey) || 
              (settings.defaultAPI === 'groq' && !settings.groqApiKey)) && (
              <span className="text-xs bg-red-100 text-red-800 px-2 py-1 rounded">No Key</span>
            )}
          </div>
        </div>
      </div>

      {/* Recent Conversations Selection */}
      <div className="bg-white rounded-lg border border-gray-200 p-4">
        <h2 className="text-sm font-medium text-gray-900 mb-2">Include Recent Conversations</h2>
        <div className="space-y-2">
          <p className="text-xs text-gray-600">
            Select how many recent conversations to include:
          </p>
          <div className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((count) => (
              <button
                key={count}
                onClick={() => onIncludeRecentConversationsChange(count)}
                className={`px-2 py-1 text-xs rounded border transition-colors text-center ${
                  includeRecentConversations === count
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                }`}
              >
                {count === 0 ? 'None' : `${count} ${count === 1 ? 'conv' : 'convs'}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error Display */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-3">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {/* Summarize Button */}
      <button
        onClick={onSummarizeAndSwitch}
        disabled={isLoading || !currentPlatform || ((settings.defaultAPI === 'openai' && !settings.openaiApiKey) || (settings.defaultAPI === 'groq' && !settings.groqApiKey))}
        className="w-full bg-primary-600 text-white py-3 px-4 rounded-lg font-medium hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center space-x-2"
      >
        {isLoading ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Processing...</span>
          </>
        ) : (
          <>
            <Brain className="w-5 h-5" />
            <span>Summarize</span>
            <span className="text-xs bg-white/20 px-2 py-1 rounded">
              via {settings.defaultAPI === 'openai' ? 'OpenAI' : 'Groq'}
            </span>
          </>
        )}
      </button>

      {/* Summary Display */}
      {summary && (
        <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
          <h3 className="text-sm font-medium text-gray-900">Generated Summary</h3>
          <div className="space-y-3">
            <div>
              <span className="text-xs font-medium text-gray-500">Topic:</span>
              <p className="text-sm text-gray-900">{summary.topic}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500">Overall Summary:</span>
              <p className="text-sm text-gray-900 line-clamp-3">{summary.summary}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500">User Questions:</span>
              <p className="text-sm text-gray-900 line-clamp-2">{summary.userQuestions}</p>
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500">LLM Answers Provided:</span>
              <p className="text-sm text-gray-900 line-clamp-2">{summary.llmSolutions}</p>
            </div>
            {summary.recentConversations && (
              <div>
                <span className="text-xs font-medium text-gray-500">Recent Conversations:</span>
                <p className="text-sm text-gray-900 line-clamp-3">{summary.recentConversations}</p>
              </div>
            )}
            {summary.attachmentsUsed && (
              <div className="bg-yellow-50 border border-yellow-200 rounded p-2">
                <p className="text-xs text-yellow-700">
                  ⚠️ This conversation contained attachments. Please re-upload them in the new chat.
                </p>
              </div>
            )}
          </div>
          
          {/* Action Buttons */}
          <div className="flex space-x-2 pt-2">
            <button
              onClick={onCopySummary}
              data-copy-button
              className="flex-1 bg-gray-100 text-gray-700 py-2 px-3 rounded text-sm font-medium hover:bg-gray-200 transition-colors flex items-center justify-center space-x-1"
            >
              <Copy className="w-4 h-4" />
              <span>Copy</span>
            </button>
            <button
              onClick={onDownloadSummary}
              className="flex-1 bg-gray-100 text-gray-700 py-2 px-3 rounded text-sm font-medium hover:bg-gray-200 transition-colors flex items-center justify-center space-x-1"
            >
              <Download className="w-4 h-4" />
              <span>Download</span>
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

interface SettingsTabProps {
  settings: ExtensionSettings;
  onUpdateSettings: (settings: ExtensionSettings) => void;
  onBack: () => void;
}

const SettingsTab: React.FC<SettingsTabProps> = ({ settings, onUpdateSettings, onBack }) => {
  const handleAPIChange = (api: 'openai' | 'groq') => {
    onUpdateSettings({ ...settings, defaultAPI: api });
  };

  const handleApiKeyChange = (api: 'openai' | 'groq', key: string) => {
    onUpdateSettings({
      ...settings,
      [api === 'openai' ? 'openaiApiKey' : 'groqApiKey']: key
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center space-x-3">
        <button
          onClick={onBack}
          className="p-1 text-gray-500 hover:text-gray-700 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-lg font-medium text-gray-900">Settings</h2>
      </div>
      
      {/* API Selection */}
      <div className="bg-white rounded-lg border border-gray-200 p-4">
        <h3 className="text-sm font-medium text-gray-900 mb-3">Summarization API</h3>
        <div className="space-y-2">
          <label className="flex items-center justify-between p-2 rounded border border-gray-200 hover:bg-gray-50">
            <div className="flex items-center space-x-2">
              <input
                type="radio"
                name="api"
                checked={settings.defaultAPI === 'openai'}
                onChange={() => handleAPIChange('openai')}
                className="text-primary-600"
              />
              <span className="text-sm text-gray-700">OpenAI API</span>
            </div>
            <div className="flex items-center space-x-1">
              {settings.defaultAPI === 'openai' && (
                <span className="text-xs bg-primary-100 text-primary-800 px-2 py-1 rounded">Selected</span>
              )}
              {settings.openaiApiKey && (
                <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">✓ Key Set</span>
              )}
              {!settings.openaiApiKey && (
                <span className="text-xs bg-red-100 text-red-800 px-2 py-1 rounded">No Key</span>
              )}
            </div>
          </label>
          <label className="flex items-center justify-between p-2 rounded border border-gray-200 hover:bg-gray-50">
            <div className="flex items-center space-x-2">
              <input
                type="radio"
                name="api"
                checked={settings.defaultAPI === 'groq'}
                onChange={() => handleAPIChange('groq')}
                className="text-primary-600"
              />
              <span className="text-sm text-gray-700">Groq API</span>
            </div>
            <div className="flex items-center space-x-1">
              {settings.defaultAPI === 'groq' && (
                <span className="text-xs bg-primary-100 text-primary-800 px-2 py-1 rounded">Selected</span>
              )}
              {settings.groqApiKey && (
                <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">✓ Key Set</span>
              )}
              {!settings.groqApiKey && (
                <span className="text-xs bg-red-100 text-red-800 px-2 py-1 rounded">No Key</span>
              )}
            </div>
          </label>
        </div>
      </div>

      {/* API Keys */}
      <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-4">
        <h3 className="text-sm font-medium text-gray-900">API Keys</h3>
        
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            OpenAI API Key
          </label>
          <input
            type="password"
            value={settings.openaiApiKey}
            onChange={(e) => handleApiKeyChange('openai', e.target.value)}
            placeholder="sk-..."
            className="w-full px-3 py-2 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          />
        </div>
        
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">
            Groq API Key
          </label>
          <input
            type="password"
            value={settings.groqApiKey}
            onChange={(e) => handleApiKeyChange('groq', e.target.value)}
            placeholder="gsk_..."
            className="w-full px-3 py-2 border border-gray-300 rounded text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
          />
        </div>
      </div>

      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
        <p className="text-xs text-blue-700">
          🔒 Your API keys are stored locally and only used for summarization requests.
        </p>
      </div>
    </div>
  );
};

export default App;
