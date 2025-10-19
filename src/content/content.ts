// Inline types and platform configs to avoid import issues in content scripts
type LLMPlatform = 'chatgpt' | 'claude' | 'gemini';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface ChatExtractionResult {
  messages: ChatMessage[];
  attachmentsUsed: boolean;
  platform: LLMPlatform;
}

interface PlatformConfig {
  name: string;
  url: string;
  selectors: {
    messages: string;
    userMessage: string;
    assistantMessage: string;
    attachments: string;
  };
}

const PLATFORM_CONFIGS: Record<LLMPlatform, PlatformConfig> = {
  chatgpt: {
    name: 'ChatGPT',
    url: 'https://chat.openai.com',
    selectors: {
      messages: '[data-message-author-role]',
      userMessage: '[data-message-author-role="user"]',
      assistantMessage: '[data-message-author-role="assistant"]',
      attachments: '.group.text-token-text-primary .border-token-border-default .truncate.font-semibold'
    }
  },
  claude: {
    name: 'Claude',
    url: 'https://claude.ai',
    selectors: {
      messages: '[data-testid="conversation-turn"], .conversation-turn, [class*="conversation"], [class*="message"], [data-message-id], .font-large, .font-claude-response, .font-user-message',
      userMessage: '[data-testid="user-turn"], .user-turn, [class*="user-message"], [class*="human"], .font-user-message',
      assistantMessage: '[data-testid="assistant-turn"], .assistant-turn, [class*="assistant-message"], [class*="claude-message"], .font-assistant-message, .font-claude-response',
      attachments: '.attachment, [data-attachment], [class*="attachment"], [class*="file"], [data-testid="attachment"]'
    }
  },
  gemini: {
    name: 'Gemini',
    url: 'https://gemini.google.com',
    selectors: {
      messages: 'user-query, model-response',
      userMessage: 'user-query',
      assistantMessage: 'model-response',
      attachments: '.attachment, [data-attachment]'
    }
  }
};

function detectPlatform(): LLMPlatform | null {
  const hostname = window.location.hostname;
  const fullUrl = window.location.href;
  
  
  // More comprehensive ChatGPT detection
  if (hostname.includes('openai.com') || 
      hostname.includes('chatgpt') ||
      fullUrl.includes('chat.openai.com') ||
      fullUrl.includes('chatgpt.com')) {
    return 'chatgpt';
  } 
  // More comprehensive Claude detection
  else if (hostname.includes('claude.ai') || 
           hostname.includes('anthropic.com') ||
           fullUrl.includes('claude.ai') ||
           fullUrl.includes('anthropic.com')) {
    return 'claude';
  } 
  // More comprehensive Gemini detection
  else if (hostname.includes('gemini.google.com') || 
           hostname.includes('bard.google.com') ||
           fullUrl.includes('gemini.google.com') ||
           fullUrl.includes('bard.google.com')) {
    return 'gemini';
  }
  
  
  return null;
}

class ChatExtractor {
  private platform: LLMPlatform | null = null;
  private config = PLATFORM_CONFIGS;

  constructor() {
    this.platform = detectPlatform();
    this.setupUrlChangeListener();
  }

  private setupUrlChangeListener(): void {
    // Store the initial platform
    let lastPlatform = this.platform;
    
    // Check for platform changes every 2 seconds
    setInterval(() => {
      const currentPlatform = detectPlatform();
      if (currentPlatform !== lastPlatform) {
        this.platform = currentPlatform;
        lastPlatform = currentPlatform;
        this.notifyPlatformChange();
      }
    }, 2000); // Check every 2 seconds

    // Also listen for URL changes (back/forward navigation)
    window.addEventListener('popstate', () => {
      const newPlatform = detectPlatform();
      if (newPlatform !== this.platform) {
        this.platform = newPlatform;
        this.notifyPlatformChange();
      }
    });

    // Listen for hash changes (some sites use hash routing)
    window.addEventListener('hashchange', () => {
      const newPlatform = detectPlatform();
      if (newPlatform !== this.platform) {
        this.platform = newPlatform;
        this.notifyPlatformChange();
      }
    });
  }

  private notifyPlatformChange(): void {
    // Notify the popup that the platform has changed
    try {
      chrome.runtime.sendMessage({
        action: 'platformChanged',
        platform: this.platform
      });
    } catch (error) {
      // Silently handle notification errors
    }
  }

  extractChatContent(): ChatExtractionResult {
    if (!this.platform) {
      throw new Error('Unsupported platform');
    }

    const config = this.config[this.platform];
    const messages = this.extractMessages(config);
    const attachmentsUsed = this.detectAttachments(config);

    return {
      messages,
      attachmentsUsed,
      platform: this.platform
    };
  }

  private extractMessages(config: any): ChatMessage[] {
    const messageElements = document.querySelectorAll(config.selectors.messages);
    
    const messages: ChatMessage[] = [];

    messageElements.forEach((element) => {
      const role = this.determineRole(element, config);
      const content = this.extractMessageContent(element);
      
      
      if (content.trim()) {
        messages.push({
          role,
          content: content.trim(),
          timestamp: new Date().toISOString()
        });
      }
    });

    return messages;
  }

  private determineRole(element: Element, config: any): 'user' | 'assistant' {
    // Check for user message indicators using CSS classes
    if (element.classList.contains('font-user-message') ||
        element.classList.contains('user-message') ||
        element.matches(config.selectors.userMessage) || 
        element.getAttribute('data-message-author-role') === 'user') {
      return 'user';
    }
    
    // Check for assistant message indicators using CSS classes
    if (element.classList.contains('font-claude-response') ||
        element.classList.contains('font-assistant-message') ||
        element.classList.contains('claude-message') ||
        element.classList.contains('assistant-message') ||
        element.matches(config.selectors.assistantMessage) || 
        element.getAttribute('data-message-author-role') === 'assistant') {
      return 'assistant';
    }
    
    // For Claude, check if it contains assistant-specific content
    if (config.name === 'Claude') {
      // Look for common Claude assistant indicators
      const text = element.textContent || '';
      if (text.includes('Claude') || 
          element.querySelector('[data-testid="assistant-turn"]') ||
          element.querySelector('.assistant-turn') ||
          element.classList.contains('conversation-turn') && !element.classList.contains('user-turn')) {
        return 'assistant';
      }
    }
    
    // Default to assistant for unknown cases
    return 'assistant';
  }

  private extractMessageContent(element: Element): string {
    // Try different content extraction strategies
    const strategies = [
      // Strategy 1: Direct textContent
      () => element.textContent || '',
      
      // Strategy 2: innerText (preserves formatting)
      () => (element as HTMLElement).innerText || '',
      
      // Strategy 3: For Claude assistant messages, look for specific content structure
      () => {
        if (element.classList.contains('font-claude-response')) {
          
          // Look for the main content div with grid structure
          const contentDiv = element.querySelector('.grid-cols-1.grid.gap-2\\.5.standard-markdown');
          if (contentDiv) {
            const content = contentDiv.textContent || '';
            if (content.trim().length > 10) {
              return content;
            }
          }
          
          // Fallback: look for any div with substantial content
          const allDivs = element.querySelectorAll('div');
          for (const div of allDivs) {
            const content = div.textContent || '';
            if (content.trim().length > 50) { // More substantial content
              return content;
            }
          }
          
          // Last resort: direct text content
          const allText = element.textContent || '';
          return allText;
        }
        return '';
      },
      
      // Strategy 4: For Gemini messages, look for specific content structure
      () => {
        if (element.tagName === 'USER-QUERY') {
          
          // Look for the query text content
          const queryText = element.querySelector('.query-text.gds-body-l');
          if (queryText) {
            const content = queryText.textContent || '';
            return content;
          }
          
          // Fallback: direct text content
          const allText = element.textContent || '';
          return allText;
        }
        
        if (element.tagName === 'MODEL-RESPONSE') {
          
          // Look for the markdown content
          const markdownContent = element.querySelector('.markdown.markdown-main-panel.tutor-markdown-rendering');
          if (markdownContent) {
            const content = markdownContent.textContent || '';
            return content;
          }
          
          // Fallback: direct text content
          const allText = element.textContent || '';
          return allText;
        }
        
        return '';
      },
      
      // Strategy 5: Look for specific content containers
      () => {
        const contentElement = element.querySelector('[data-content], .content, .message-content');
        return contentElement?.textContent || '';
      },
      
      // Strategy 6: Extract from text nodes only
      () => {
        const textNodes = Array.from(element.childNodes)
          .filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent || '');
        return textNodes.join(' ');
      }
    ];

    for (const strategy of strategies) {
      try {
        const content = strategy();
        if (content && content.trim().length > 10) {
          return content;
        }
      } catch (error) {
        console.warn('Content extraction strategy failed:', error);
      }
    }

    const fallbackContent = element.textContent || '';
    
    // If fallback is also empty, try innerText as last resort
    if (fallbackContent.trim().length === 0) {
      const innerTextContent = (element as HTMLElement).innerText || '';
      return innerTextContent;
    }
    
    return fallbackContent;
  }

  private detectAttachments(config: any): boolean {
    if (!config.selectors.attachments) return false;
    
    const elements = document.querySelectorAll(config.selectors.attachments);
    
    if (elements.length > 0) {
      return true;
    } else {
      return false;
    }
  }


  getPlatform(): LLMPlatform | null {
    return this.platform;
  }
}

// Initialize content script

// Add a visual indicator that the content script is loaded
const indicator = document.createElement('div');
indicator.id = 'llm-switcher-indicator';
indicator.style.cssText = `
  position: fixed;
  top: 10px;
  right: 10px;
  background: #4CAF50;
  color: white;
  padding: 5px 10px;
  border-radius: 5px;
  font-size: 12px;
  z-index: 10000;
  font-family: Arial, sans-serif;
`;
indicator.textContent = 'LLM Switcher Loaded';
document.body.appendChild(indicator);

// Remove indicator after 3 seconds
setTimeout(() => {
  const el = document.getElementById('llm-switcher-indicator');
  if (el) el.remove();
}, 3000);

const extractor = new ChatExtractor();

// Listen for messages from popup or background script
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'extractChat') {
    try {
      const result = extractor.extractChatContent();
      sendResponse({ success: true, data: result });
    } catch (error) {
      sendResponse({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
    return true; // Keep message channel open for async response
  }
  
  if (request.action === 'getPlatform') {
    sendResponse({ platform: extractor.getPlatform() });
    return true;
  }
});

// Notify background script when page loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    chrome.runtime.sendMessage({ action: 'pageReady', platform: extractor.getPlatform() });
  });
} else {
  chrome.runtime.sendMessage({ action: 'pageReady', platform: extractor.getPlatform() });
}
