import { ExtensionSettings, ChatSummary } from '../types';

class BackgroundService {
  constructor() {
    this.initializeEventListeners();
  }

  private initializeEventListeners() {
    // Handle extension installation
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        this.initializeSettings();
      }
    });

    // Handle messages from content scripts and popup
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      
      // Only keep message channel open for messages that need async responses
      const asyncActions = ['saveSummary', 'getSummary', 'getSettings', 'updateSettings', 'openTab'];
      return asyncActions.includes(request.action);
    });
  }

  private async handleMessage(
    request: any, 
    _sender: chrome.runtime.MessageSender, 
    sendResponse: (response: any) => void
  ) {
    try {
      switch (request.action) {
        case 'pageReady':
          // No response needed for this message
          break;
          
        case 'platformChanged':
          // Forward platform change to popup if it's open
          this.notifyPopupPlatformChange(request.platform);
          // No response needed for this message
          break;
          
        case 'saveSummary':
          await this.saveSummary(request.summary);
          sendResponse({ success: true });
          break;
          
        case 'getSummary':
          const summary = await this.getSummary(request.id);
          sendResponse({ success: true, summary });
          break;
          
        case 'getSettings':
          const settings = await this.getSettings();
          sendResponse({ success: true, settings });
          break;
          
        case 'updateSettings':
          await this.updateSettings(request.settings);
          sendResponse({ success: true });
          break;
          
        case 'openTab':
          await this.openTab(request.url, request.summary);
          sendResponse({ success: true });
          break;
          
        default:
          sendResponse({ success: false, error: 'Unknown action' });
      }
    } catch (error) {
      console.error('Background service error:', error);
      sendResponse({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
  }

  private async initializeSettings() {
    const defaultSettings: ExtensionSettings = {
      defaultAPI: 'openai',
      openaiApiKey: '',
      groqApiKey: '',
      autoDetectPlatform: true
    };

    await chrome.storage.sync.set({ settings: defaultSettings });
  }

  private async getSettings(): Promise<ExtensionSettings> {
    const result = await chrome.storage.sync.get(['settings']);
    return result.settings || {
      defaultAPI: 'openai',
      openaiApiKey: '',
      groqApiKey: '',
      autoDetectPlatform: true
    };
  }

  private async updateSettings(settings: ExtensionSettings): Promise<void> {
    await chrome.storage.sync.set({ settings });
  }

  private async saveSummary(summary: ChatSummary): Promise<string> {
    const id = `summary_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    await chrome.storage.local.set({ [id]: summary });
    return id;
  }

  private async getSummary(id: string): Promise<ChatSummary | null> {
    const result = await chrome.storage.local.get([id]);
    return result[id] || null;
  }

  private async openTab(url: string, summary?: ChatSummary): Promise<void> {
    await chrome.tabs.create({ url });
    
    if (summary) {
      // Store summary temporarily for the new tab to access
      const tempId = `temp_${Date.now()}`;
      await chrome.storage.local.set({ [tempId]: summary });
      
      // Clean up after 5 minutes
      setTimeout(async () => {
        await chrome.storage.local.remove([tempId]);
      }, 5 * 60 * 1000);
    }
  }

  private async notifyPopupPlatformChange(platform: any): Promise<void> {
    try {
      // Send message to popup if it's open
      await chrome.runtime.sendMessage({
        action: 'platformChanged',
        platform: platform
      });
    } catch (error) {
      // Silently handle popup communication errors
    }
  }
}

// Initialize background service
new BackgroundService();
