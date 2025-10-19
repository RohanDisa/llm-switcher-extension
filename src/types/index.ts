export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: string;
}

export interface ChatSummary {
  topic: string;
  summary: string;
  userQuestions: string;
  llmSolutions: string;
  attachmentsUsed: boolean;
  platform: LLMPlatform;
  timestamp: string;
  recentConversations?: string; // Recent conversations included for context
}

export type LLMPlatform = 'chatgpt' | 'claude' | 'gemini';

export interface PlatformConfig {
  name: string;
  url: string;
  selectors: {
    messages: string;
    userMessage: string;
    assistantMessage: string;
    attachments?: string;
  };
}

export interface SummarizationAPI {
  name: string;
  apiKey: string;
  endpoint: string;
  model: string;
}

export interface ExtensionSettings {
  defaultAPI: 'openai' | 'groq';
  openaiApiKey: string;
  groqApiKey: string;
  autoDetectPlatform: boolean;
}

export interface ChatExtractionResult {
  messages: ChatMessage[];
  attachmentsUsed: boolean;
  platform: LLMPlatform;
}
