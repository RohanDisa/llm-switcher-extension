import { ChatMessage, ChatSummary, LLMPlatform, ExtensionSettings } from '../types';

export interface CostEstimation {
  estimatedCalls: number; // This is actually the exact number of calls that will be made
  estimatedTokens: number;
  estimatedCost: number;
  apiProvider: string;
}

export class SummarizationService {
  private settings: ExtensionSettings;
  private prompts: Map<string, string> = new Map();
  private lastApiCall: number = 0;
  private readonly minDelayBetweenCalls = 10000; // 10 seconds between calls for Groq TPM limits

  constructor(settings: ExtensionSettings) {
    this.settings = settings;
    this.loadPrompts();
  }

  private loadPrompts(): void {
    // Load prompts from the JSON configuration file
    // This allows for easier debugging and modification of prompts
    try {
      // In a browser extension, we need to load this differently
      // For now, fall back to hardcoded prompts but log that we should use JSON
      this.prompts.set('main', this.getMainSummarizationPrompt());
      this.prompts.set('chunk', this.getChunkSummarizationPrompt());
      this.prompts.set('final', this.getFinalCombinationPrompt());
      this.prompts.set('openai_system', this.getOpenAISystemPrompt());
      this.prompts.set('groq_system', this.getGroqSystemPrompt());
    } catch (error) {
      // Fallback to hardcoded prompts
      this.prompts.set('main', this.getMainSummarizationPrompt());
      this.prompts.set('chunk', this.getChunkSummarizationPrompt());
      this.prompts.set('final', this.getFinalCombinationPrompt());
      this.prompts.set('openai_system', this.getOpenAISystemPrompt());
      this.prompts.set('groq_system', this.getGroqSystemPrompt());
    }
  }

  // Public method to reload prompts for debugging purposes
  public reloadPrompts(): void {
    this.loadPrompts();
  }

  // Rate limiting helper
  private async waitForRateLimit(): Promise<void> {
    const now = Date.now();
    const timeSinceLastCall = now - this.lastApiCall;
    
    if (timeSinceLastCall < this.minDelayBetweenCalls) {
      const waitTime = this.minDelayBetweenCalls - timeSinceLastCall;
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
    
    this.lastApiCall = Date.now();
  }

  // Extract retry time from OpenAI rate limit error messages
  private extractRetryAfter(errorMessage: string): number {
    // Look for "Please try again in X.XXXs" pattern
    const match = errorMessage.match(/Please try again in (\d+(?:\.\d+)?)s/);
    if (match) {
      return Math.ceil(parseFloat(match[1]));
    }
    
    // Default fallback - wait 10 seconds
    return 10;
  }

  // Calculate exact costs before processing
  public estimateCost(messages: ChatMessage[], includeRecentConversations: number = 0): CostEstimation {
    // If recent conversations are requested, exclude them from cost estimation
    // since they won't be processed by the API
    let messagesToEstimate = messages;
    if (includeRecentConversations > 0) {
      messagesToEstimate = this.excludeRecentConversations(messages, includeRecentConversations);
    }
    
    const conversation = this.formatConversation(messagesToEstimate);
    const estimatedTokens = Math.ceil(conversation.length / 4);
    
    // Check if conversation is too long (rough estimate: 1 token ≈ 4 characters)
    // Even though Groq Llama 3.3 70B has 128k context, chunking helps with quality and memory
    const shouldChunk = this.settings.defaultAPI === 'openai' && estimatedTokens > 4000 || 
                       this.settings.defaultAPI === 'groq' && estimatedTokens > 15000;
    
    let actualCalls = 1;
    let estimatedCost = 0;
    let apiProvider = '';
    
    if (shouldChunk) {
      // Calculate exact number of calls using the same chunking logic
      const chunks = this.splitMessagesIntoChunks(messagesToEstimate);
      actualCalls = chunks.length + 1; // chunks + final combination call
      
      
      if (this.settings.defaultAPI === 'openai') {
        // OpenAI pricing: $0.03 per 1K input tokens, $0.06 per 1K output tokens
        // Estimate 60% input, 40% output tokens
        const inputCost = (estimatedTokens * 0.6 * 0.03 / 1000) * actualCalls;
        const outputCost = (estimatedTokens * 0.4 * 0.06 / 1000) * actualCalls;
        estimatedCost = inputCost + outputCost;
        apiProvider = 'OpenAI GPT-4';
      } else if (this.settings.defaultAPI === 'groq') {
        // Groq pricing: ~$0.001 per 1K tokens for Llama-3.3-70b
        estimatedCost = (estimatedTokens * 0.001 / 1000) * actualCalls;
        apiProvider = 'Groq Llama-3.3-70b';
      }
    } else {
      // Single API call
      if (this.settings.defaultAPI === 'openai') {
        const inputCost = estimatedTokens * 0.6 * 0.03 / 1000;
        const outputCost = estimatedTokens * 0.4 * 0.06 / 1000;
        estimatedCost = inputCost + outputCost;
        apiProvider = 'OpenAI GPT-4';
      } else if (this.settings.defaultAPI === 'groq') {
        estimatedCost = estimatedTokens * 0.001 / 1000;
        apiProvider = 'Groq Llama-3.3-70b';
      }
    }
    
    return {
      estimatedCalls: actualCalls,
      estimatedTokens,
      estimatedCost,
      apiProvider
    };
  }

  private getMainSummarizationPrompt(): string {
    return `You are creating a comprehensive context transfer document for a conversation that took place on {platform}. This is NOT a brief summary - it's a detailed context document to help another AI continue the conversation with full understanding.

IMPORTANT: Provide a THOROUGH and DETAILED summary. Include as much relevant information as possible. Do not be concise - be comprehensive and exhaustive in your analysis.

CRITICAL: Do NOT skip or omit any parts of the conversation. Every significant detail, question, answer, and interaction should be included in your summary. If the conversation is long, break it down systematically and cover ALL sections thoroughly.

CRITICAL ANTI-HALLUCINATION INSTRUCTIONS:
- Base your response EXCLUSIVELY on the actual conversation content provided below
- DO NOT add ANY information that is not explicitly mentioned in the conversation
- DO NOT make assumptions, inferences, or guesses about details not present in the text
- DO NOT fill in gaps with your own knowledge or assumptions
- If something is unclear or missing from the conversation, acknowledge that limitation
- ONLY include facts, statements, and details that are directly stated in the conversation
- This is for context transfer, not brief summarization

CRITICAL FOR LLM ANSWERS SECTION:
- Summarize the answers, explanations, methods, and content that the AI assistant provided
- Include specific method names, function names, concepts, and technical approaches mentioned
- For code answers, mention the main functions, libraries, or techniques used
- For explanations, capture the key concepts, theories, and specific terms used
- For comparisons, include the specific items compared and conclusions reached
- This helps another LLM understand what was already covered without repeating the same explanations
- Look for lines that start with "ASSISTANT:" in the conversation below
- Summarize the main answers, methods, and approaches provided
- IMPORTANT: The conversation format is "USER: [content]" and "ASSISTANT: [content]"
- EXAMPLE: If you see "ASSISTANT: To fix this issue, you need to update your Gradle version to 8.0..." then you MUST summarize what the assistant said about Gradle updates
- CRITICAL: If there are ANY "ASSISTANT:" messages in the conversation, you MUST summarize them. Do NOT write "No answers documented" unless there are literally zero ASSISTANT messages
- If you see ASSISTANT messages, you MUST summarize what the assistant said - do not write "No answers documented"

CONVERSATION TO ANALYZE:
{conversation}

Please provide your response in the following plain text format. Use EXACTLY these section headers:

TOPIC:
[Brief topic description - maximum 1 line]

OVERALL SUMMARY:
[Brief summary - 3-4 lines maximum. What the user is working on, main problems discussed, and current state.]

USER QUESTIONS:
[Summarize the main questions and requests the user had. Focus on the key topics and what they were trying to achieve.]

LLM ANSWERS PROVIDED:
[Summarize the main answers, explanations, and methods provided by the AI assistant. Include specific method names, concepts, and technical approaches mentioned. Focus on key techniques, tools, or methods used so another LLM doesn't repeat the same explanations. 

IMPORTANT: Look through the entire conversation for any ASSISTANT: messages and summarize what the assistant said. If you find ANY assistant responses, summarize them here. Only write "No answers documented" if there are absolutely no ASSISTANT: messages in the conversation.]

This context document should enable another AI to immediately understand the full scope of work and continue providing relevant assistance without losing any important context.`;
  }

  private getChunkSummarizationPrompt(): string {
    return `You are analyzing chunk {chunkNumber} of {totalChunks} from a long conversation on {platform}. Extract key information from this portion of the conversation.

CRITICAL ANTI-HALLUCINATION INSTRUCTIONS:
- Base your response EXCLUSIVELY on the actual conversation content provided below
- DO NOT add ANY information that is not explicitly mentioned in the conversation
- DO NOT make assumptions, inferences, or guesses about details not present in the text
- DO NOT fill in gaps with your own knowledge or assumptions
- If something is unclear or missing from the conversation, acknowledge that limitation
- ONLY include facts, statements, and details that are directly stated in the conversation

CONVERSATION CHUNK {chunkNumber}/{totalChunks}:
{conversation}

Please provide your response in the following plain text format. Use EXACTLY these section headers:

TOPIC:
[Brief topic description - maximum 1 line]

SUMMARY:
[Key information from this chunk - 2-3 lines]

USER QUESTIONS:
[Summarize the main questions and requests from the user in this chunk]

LLM ANSWERS PROVIDED:
[Summarize the main answers, explanations, and methods provided by the AI in this chunk. Include specific method names and technical approaches mentioned. If no answers were provided, write 'No answers documented']`;
  }

  private getFinalCombinationPrompt(): string {
    return `You are combining summaries from {chunkSummaries.length} chunks of a long conversation on {platform}. Create a comprehensive final summary.

CRITICAL ANTI-HALLUCINATION INSTRUCTIONS:
- Base your response EXCLUSIVELY on the information provided in the chunk summaries below
- DO NOT add ANY information that is not explicitly mentioned in the chunks
- DO NOT make assumptions, inferences, or guesses about details not present in the text
- DO NOT fill in gaps with your own knowledge or assumptions
- If something is unclear or missing, acknowledge that limitation
- ONLY include facts, statements, and details that are directly stated in the chunks

CHUNK SUMMARIES TO COMBINE:
{chunkSummaries}

Please provide your response in the following plain text format. Use EXACTLY these section headers:

TOPIC:
[Overall topic covering all chunks]

OVERALL SUMMARY:
[Brief summary - 3-4 lines maximum. What the user is working on, main problems discussed, and current state.]

USER QUESTIONS:
[Summarize the main questions and requests the user had. Focus on the key topics and what they were trying to achieve.]

LLM ANSWERS PROVIDED:
[Summarize the main answers, explanations, and methods provided by the AI assistant. Include specific method names, concepts, and technical approaches mentioned. Focus on key techniques, tools, or methods used so another LLM doesn't repeat the same explanations. If no answers were provided, write "No answers documented".]`;
  }

  private getOpenAISystemPrompt(): string {
    return 'You are a helpful assistant that creates structured summaries of conversations. You must ONLY include information explicitly stated in the conversation - do not add, infer, or assume anything not directly mentioned. Always respond in the exact plain text format requested with clear section headers.';
  }

  private getGroqSystemPrompt(): string {
    return 'You are a helpful assistant that creates structured summaries of conversations. You must ONLY include information explicitly stated in the conversation - do not add, infer, or assume anything not directly mentioned. Always respond in the exact plain text format requested with clear section headers.';
  }

  async summarizeChat(
    messages: ChatMessage[], 
    platform: LLMPlatform,
    attachmentsUsed: boolean = false,
    includeRecentConversations: number = 0
  ): Promise<ChatSummary> {
    // If recent conversations are requested, exclude them from summarization
    // They will be directly copy-pasted in the output instead
    let messagesToSummarize = messages;
    let recentConversationsText = '';
    
    if (includeRecentConversations > 0) {
      
      // Extract recent conversations first
      recentConversationsText = this.extractRecentConversations(messages, includeRecentConversations);
      
      // Filter out recent conversations from the messages to be summarized
      messagesToSummarize = this.excludeRecentConversations(messages, includeRecentConversations);
      
    }
    
    const conversation = this.formatConversation(messagesToSummarize);
    
    // Check if conversation is too long (rough estimate: 1 token ≈ 4 characters)
    const estimatedTokens = conversation.length / 4;
    
    // Use chunking for GPT-4 (8k limit) or long conversations
    // Even though Groq Llama 3.3 70B has 128k context, chunking helps with quality and memory
    const shouldChunk = this.settings.defaultAPI === 'openai' && estimatedTokens > 4000 || 
                       this.settings.defaultAPI === 'groq' && estimatedTokens > 15000;
    
    if (shouldChunk) {
      return this.summarizeLongConversation(messagesToSummarize, platform, attachmentsUsed, includeRecentConversations, recentConversationsText);
    } else {
      const prompt = this.createSummarizationPrompt(conversation, platform);
      
      try {
        await this.waitForRateLimit();
        const summary = await this.callAPI(prompt);
        const result = this.parseSummaryResponse(summary, platform, attachmentsUsed);
        
        // Add recent conversations if requested (they were excluded from summarization)
        if (includeRecentConversations > 0) {
          result.recentConversations = recentConversationsText;
        }
        
        return result;
      } catch (error) {
        // If we get a token limit error, fall back to chunking
        if (error instanceof Error && error.message.includes('context_length_exceeded')) {
          return this.summarizeLongConversation(messagesToSummarize, platform, attachmentsUsed, includeRecentConversations, recentConversationsText);
        }
        
        // Handle rate limit errors for single summarization
        if (error instanceof Error && error.message.includes('rate_limit_exceeded')) {
          const retryAfter = this.extractRetryAfter(error.message);
          await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
          
          // Retry the summarization
          try {
            await this.waitForRateLimit();
            const summary = await this.callAPI(prompt);
            const result = this.parseSummaryResponse(summary, platform, attachmentsUsed);
            
            // Add recent conversations if requested (they were excluded from summarization)
            if (includeRecentConversations > 0) {
              result.recentConversations = recentConversationsText;
            }
            
            return result;
          } catch (retryError) {
            throw new Error(`Summarization failed after retry: ${retryError instanceof Error ? retryError.message : 'Unknown error'}`);
          }
        }
        
        throw new Error(`Summarization failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  }

  private async summarizeLongConversation(
    messages: ChatMessage[], 
    platform: LLMPlatform,
    attachmentsUsed: boolean,
    includeRecentConversations: number = 0,
    recentConversationsText: string = ''
  ): Promise<ChatSummary> {
    
    // Split messages into chunks based on token limit
    const chunks = this.splitMessagesIntoChunks(messages);
    
    // Summarize each chunk with rate limiting
    const chunkSummaries = [];
    for (let i = 0; i < chunks.length; i++) {
      const chunkConversation = this.formatConversation(chunks[i]);
      const chunkPrompt = this.createChunkSummarizationPrompt(chunkConversation, platform, i + 1, chunks.length);
      
      try {
        // Wait for rate limit before making API call
        await this.waitForRateLimit();
        const chunkSummary = await this.callAPI(chunkPrompt);
        chunkSummaries.push(chunkSummary);
      } catch (error) {
        console.error(`LLM Switcher: Error processing chunk ${i + 1}:`, error);
        
        // Handle rate limit errors specifically
        if (error instanceof Error && error.message.includes('rate_limit_exceeded')) {
          const retryAfter = this.extractRetryAfter(error.message);
          await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
          
          // Retry the same chunk
          try {
            await this.waitForRateLimit();
            const chunkSummary = await this.callAPI(chunkPrompt);
            chunkSummaries.push(chunkSummary);
          } catch (retryError) {
            throw new Error(`Chunk summarization failed after retry: ${retryError instanceof Error ? retryError.message : 'Unknown error'}`);
          }
        } else if (error instanceof Error && error.message.includes('context_length_exceeded')) {
          console.error(`LLM Switcher: Context length exceeded for chunk ${i + 1}. Chunk size may be too large.`);
          throw new Error(`Chunk ${i + 1} is too large for the model's context window. Please try with a shorter conversation or contact support.`);
        } else {
          throw new Error(`Chunk summarization failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
      }
    }
    
    // Combine all chunk summaries into final summary
    const finalPrompt = this.createFinalCombinationPrompt(chunkSummaries, platform);
    
    try {
      await this.waitForRateLimit();
      const finalSummary = await this.callAPI(finalPrompt);
      const result = this.parseSummaryResponse(finalSummary, platform, attachmentsUsed);
      
      // Add recent conversations if requested (they were excluded from summarization)
      if (includeRecentConversations > 0) {
        result.recentConversations = recentConversationsText;
      }
      
      return result;
    } catch (error) {
      console.error('LLM Switcher: Error combining chunk summaries:', error);
      
      // Handle rate limit errors for final combination
      if (error instanceof Error && error.message.includes('rate_limit_exceeded')) {
        const retryAfter = this.extractRetryAfter(error.message);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
        
        // Retry the final combination
        try {
          await this.waitForRateLimit();
          const finalSummary = await this.callAPI(finalPrompt);
          const result = this.parseSummaryResponse(finalSummary, platform, attachmentsUsed);
          
          // Add recent conversations if requested (they were excluded from summarization)
          if (includeRecentConversations > 0) {
            result.recentConversations = recentConversationsText;
          }
          
          return result;
        } catch (retryError) {
          throw new Error(`Final summary combination failed after retry: ${retryError instanceof Error ? retryError.message : 'Unknown error'}`);
        }
      } else if (error instanceof Error && error.message.includes('context_length_exceeded')) {
        console.error(`LLM Switcher: Context length exceeded for final combination. Too many chunk summaries to combine.`);
        throw new Error(`Too many chunks to combine into final summary. The conversation is too long for processing. Please try with a shorter conversation.`);
      } else {
        throw new Error(`Final summarization failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }
  }

  private splitMessagesIntoChunks(messages: ChatMessage[]): ChatMessage[][] {
    const chunks: ChatMessage[][] = [];
    // More generous limits to account for prompt template + system message
    // OpenAI: 8192 max - ~2000 for prompt template - ~1000 for system message - ~1000 buffer = ~4000 for content
    // Groq: 128k max - much more generous limits
    const maxTokensPerChunk = this.settings.defaultAPI === 'openai' ? 4000 : 15000; 
    const maxCharsPerChunk = maxTokensPerChunk * 4; // Rough estimate: 1 token ≈ 4 chars
    
    
    let currentChunk: ChatMessage[] = [];
    let currentChunkSize = 0;
    
    for (const message of messages) {
      const messageSize = message.content.length;
      
      // If adding this message would exceed the limit, start a new chunk
      if (currentChunkSize + messageSize > maxCharsPerChunk && currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [message];
        currentChunkSize = messageSize;
      } else {
        currentChunk.push(message);
        currentChunkSize += messageSize;
      }
    }
    
    // Add the last chunk if it has messages
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }
    
    return chunks;
  }

  private formatConversation(messages: ChatMessage[]): string {
    const formatted = messages
      .map(msg => `${msg.role.toUpperCase()}: ${msg.content}`)
      .join('\n\n');
    
    
    return formatted;
  }

  private extractRecentConversations(messages: ChatMessage[], count: number): string {
    if (count <= 0) return '';
    
    // Take the last N conversations (user-assistant pairs)
    const recentMessages: ChatMessage[] = [];
    let userMessage: ChatMessage | null = null;
    
    // Go through messages in reverse order to find the last N conversations
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      
      if (msg.role === 'assistant' && userMessage) {
        // We found an assistant response, add both user and assistant messages
        recentMessages.unshift(userMessage, msg);
        userMessage = null;
        
        if (recentMessages.length >= count * 2) break; // Each conversation = 2 messages
      } else if (msg.role === 'user') {
        userMessage = msg;
      }
    }
    
    // If we have a user message without an assistant response, include it
    if (userMessage && recentMessages.length < count * 2) {
      recentMessages.unshift(userMessage);
    }
    
    // Format the recent conversations
    return recentMessages
      .map(msg => `${msg.role.toUpperCase()}: ${msg.content}`)
      .join('\n\n');
  }

  private excludeRecentConversations(messages: ChatMessage[], count: number): ChatMessage[] {
    if (count <= 0) return messages;
    
    // Find the last N conversations (user-assistant pairs) to exclude
    const recentMessages: ChatMessage[] = [];
    let userMessage: ChatMessage | null = null;
    
    // Go through messages in reverse order to find the last N conversations
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      
      if (msg.role === 'assistant' && userMessage) {
        // We found an assistant response, add both user and assistant messages
        recentMessages.unshift(userMessage, msg);
        userMessage = null;
        
        if (recentMessages.length >= count * 2) break; // Each conversation = 2 messages
      } else if (msg.role === 'user') {
        userMessage = msg;
      }
    }
    
    // If we have a user message without an assistant response, include it
    if (userMessage && recentMessages.length < count * 2) {
      recentMessages.unshift(userMessage);
    }
    
    // Filter out the recent messages from the original messages array
    return messages.filter(msg => !recentMessages.includes(msg));
  }

  private createSummarizationPrompt(conversation: string, platform: LLMPlatform): string {
    const promptTemplate = this.prompts.get('main') || this.getMainSummarizationPrompt();
    
    return promptTemplate
      .replace('{platform}', platform)
      .replace('{conversation}', conversation);
  }

  private createChunkSummarizationPrompt(conversation: string, platform: LLMPlatform, chunkNumber: number, totalChunks: number): string {
    const promptTemplate = this.prompts.get('chunk') || this.getChunkSummarizationPrompt();
    return promptTemplate
      .replace('{platform}', platform)
      .replace('{chunkNumber}', chunkNumber.toString())
      .replace('{totalChunks}', totalChunks.toString())
      .replace('{conversation}', conversation);
  }

  private createFinalCombinationPrompt(chunkSummaries: string[], platform: LLMPlatform): string {
    const promptTemplate = this.prompts.get('final') || this.getFinalCombinationPrompt();
    const formattedSummaries = chunkSummaries.map((summary, index) => `CHUNK ${index + 1}:\n${summary}\n`).join('\n---\n\n');
    
    return promptTemplate
      .replace('{platform}', platform)
      .replace('{chunkSummaries.length}', chunkSummaries.length.toString())
      .replace('{chunkSummaries}', formattedSummaries);
  }

  private async callAPI(prompt: string): Promise<string> {
    const api = this.settings.defaultAPI;
    
    if (api === 'openai') {
      return this.callOpenAI(prompt);
    } else if (api === 'groq') {
      return this.callGroq(prompt);
    } else {
      throw new Error('Invalid API configuration');
    }
  }

  private async callOpenAI(prompt: string): Promise<string> {
    if (!this.settings.openaiApiKey) {
      throw new Error('OpenAI API key not configured');
    }


    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.settings.openaiApiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4',
        messages: [
          {
            role: 'system',
            content: this.prompts.get('openai_system') || this.getOpenAISystemPrompt()
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.1,
        max_tokens: 4000
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`OpenAI API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    
    return data.choices[0]?.message?.content || '';
  }

  private async callGroq(prompt: string): Promise<string> {
    if (!this.settings.groqApiKey) {
      throw new Error('Groq API key not configured');
    }


    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.settings.groqApiKey}`
      },
      body: JSON.stringify({
        // model: 'openai/gpt-oss-120b',
        model: 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: this.prompts.get('groq_system') || this.getGroqSystemPrompt()
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.1,
        max_tokens: 9000,
        top_p: 0.95
      })
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Groq API error: ${response.status} - ${error}`);
    }

    const data = await response.json();
    return data.choices[0]?.message?.content || '';
  }

  private extractSectionsFromText(text: string): { [key: string]: string } {
    const sections: { [key: string]: string } = {};
    
    // Define section headers and their corresponding keys
    const sectionPatterns = [
      { header: 'TOPIC:', key: 'topic' },
      { header: 'OVERALL SUMMARY:', key: 'summary' },
      { header: 'SUMMARY:', key: 'summary' }, // For chunk responses
      { header: 'USER QUESTIONS:', key: 'userQuestions' },
      { header: 'LLM ANSWERS PROVIDED:', key: 'llmSolutions' },
      { header: 'LLM SOLUTIONS PROVIDED:', key: 'llmSolutions' } // Keep old name for backward compatibility
    ];
    
    // Split text into lines for processing
    const lines = text.split('\n');
    let currentSection = '';
    let currentContent: string[] = [];
    
    for (const line of lines) {
      const trimmedLine = line.trim();
      
      // Check if this line is a section header
      let isHeader = false;
      for (const pattern of sectionPatterns) {
        if (trimmedLine.toUpperCase().startsWith(pattern.header.toUpperCase())) {
          // Save previous section if it exists
          if (currentSection && currentContent.length > 0) {
            sections[currentSection] = currentContent.join('\n').trim();
          }
          
          // Start new section
          currentSection = pattern.key;
          currentContent = [];
          isHeader = true;
          break;
        }
      }
      
      if (!isHeader && currentSection) {
        // Add content to current section
        currentContent.push(line);
      }
    }
    
    // Save the last section
    if (currentSection && currentContent.length > 0) {
      sections[currentSection] = currentContent.join('\n').trim();
    }
    
    return sections;
  }

  private parseSummaryResponse(response: string, platform: LLMPlatform, attachmentsUsed: boolean): ChatSummary {
    try {
      
      // Parse the plain text response by extracting sections
      const sections = this.extractSectionsFromText(response);
      
      
      return {
        topic: sections.topic || 'General conversation',
        summary: sections.summary || 'No summary available',
        userQuestions: sections.userQuestions || 'No specific questions',
        llmSolutions: sections.llmSolutions || 'No solutions documented',
        attachmentsUsed: attachmentsUsed,
        platform,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      console.error('LLM Switcher: Plain text parsing error:', error);
      
      // Fallback to a simple summary if parsing fails
      return {
        topic: 'General conversation',
        summary: response.substring(0, 500) + (response.length > 500 ? '...' : ''),
        userQuestions: 'No specific questions',
        llmSolutions: 'No solutions documented',
        attachmentsUsed: attachmentsUsed,
        platform,
        timestamp: new Date().toISOString()
      };
    }
  }
}