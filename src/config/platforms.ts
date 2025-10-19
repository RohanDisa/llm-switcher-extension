import { PlatformConfig, LLMPlatform } from '../types';

export const PLATFORM_CONFIGS: Record<LLMPlatform, PlatformConfig> = {
  chatgpt: {
    name: 'ChatGPT',
    url: 'https://chat.openai.com',
    selectors: {
      messages: '[data-message-author-role]',
      userMessage: '[data-message-author-role="user"]',
      assistantMessage: '[data-message-author-role="assistant"]',
      attachments: '[data-testid="attachment"]'
    }
  },
  claude: {
    name: 'Claude',
    url: 'https://claude.ai',
    selectors: {
      messages: '.claude-message, .user-message',
      userMessage: '.user-message',
      assistantMessage: '.claude-message',
      attachments: '.attachment, [data-attachment]'
    }
  },
  gemini: {
    name: 'Gemini',
    url: 'https://gemini.google.com',
    selectors: {
      messages: '[data-role]',
      userMessage: '[data-role="user"]',
      assistantMessage: '[data-role="model"]',
      attachments: '.attachment, [data-attachment]'
    }
  }
};

export function detectPlatform(): LLMPlatform | null {
  const hostname = window.location.hostname;
  const fullUrl = window.location.href;
  
  // More comprehensive ChatGPT detection
  if (hostname.includes('openai.com') || 
      hostname.includes('chatgpt') ||
      fullUrl.includes('chat.openai.com') ||
      fullUrl.includes('chatgpt.com')) {
    return 'chatgpt';
  } else if (hostname.includes('claude.ai')) {
    return 'claude';
  } else if (hostname.includes('gemini.google.com')) {
    return 'gemini';
  }
  
  return null;
}
