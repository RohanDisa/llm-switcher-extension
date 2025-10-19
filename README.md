# LLM Switcher

A browser extension that allows users to seamlessly transfer ongoing conversations between different Large Language Model (LLM) chat platforms without losing context.

## Features

- 🔄 **Seamless Platform Switching**: Transfer conversations between ChatGPT, Claude, and Gemini
- 🧠 **AI-Powered Summarization**: Automatically summarizes conversations using OpenAI or Groq APIs
- 📎 **Attachment Awareness**: Detects and notes when attachments are used in conversations
- 🔒 **Privacy-First**: All processing happens locally; no data stored without consent
- 📱 **Modern UI**: Clean, intuitive interface built with React and Tailwind CSS

## Supported Platforms

- **ChatGPT** (chat.openai.com)
- **Claude** (claude.ai)
- **Gemini** (gemini.google.com)

## Installation

### Development Setup

1. **Clone and Install Dependencies**
   ```bash
   npm install
   ```

2. **Build the Extension**
   ```bash
   npm run build
   ```

3. **Load in Browser**
   - **Chrome**: Go to `chrome://extensions/`, enable "Developer mode", click "Load unpacked", select the project folder
   - **Edge**: Go to `edge://extensions/`, enable "Developer mode", click "Load unpacked", select the project folder

### Production Installation

1. Build the extension: `npm run build`
2. Create a ZIP file of the `dist` folder
3. Submit to Chrome Web Store or Edge Add-ons

## Configuration

### API Keys Setup

1. Open the extension popup
2. Click the Settings icon
3. Configure your API keys:
   - **OpenAI API Key**: Get from [OpenAI Platform](https://platform.openai.com/api-keys)
   - **Groq API Key**: Get from [Groq Console](https://console.groq.com/keys)

### API Selection

Choose between:
- **OpenAI API** (default): Uses GPT-3.5-turbo for summarization
- **Groq API**: Uses Llama 3 for faster, cost-efficient processing

## Usage

1. **Start a Conversation**: Chat with any supported LLM platform
2. **Summarize**: Click "Summarize & Switch" in the extension popup
3. **Review Summary**: The extension will generate a structured summary
4. **Switch Platforms**: Choose your target platform to continue the conversation
5. **Paste Summary**: Copy and paste the summary into the new platform

## How It Works

1. **Content Extraction**: Reads visible chat content from the current page
2. **AI Summarization**: Sends conversation to your chosen API for summarization
3. **Structured Output**: Generates a JSON-formatted summary with:
   - Main topic and context
   - Key points and findings
   - Last user question
   - Attachment usage notes
4. **Platform Switching**: Opens target platform with summary ready to paste

## Privacy & Security

- ✅ All processing happens locally in your browser
- ✅ No chat data is stored or transmitted without explicit user action
- ✅ API keys are stored locally and only used for summarization requests
- ✅ Follows Chrome WebExtension Manifest V3 guidelines
- ✅ No tracking or analytics

## Technical Stack

- **Frontend**: React + TypeScript + Tailwind CSS
- **Extension Framework**: Chrome Manifest V3 (Edge compatible)
- **APIs**: OpenAI + Groq
- **Storage**: Chrome Storage API
- **Build Tool**: Vite

## Development

### Project Structure

```
src/
├── background/          # Service worker
├── content/            # Content scripts for DOM interaction
├── popup/              # Extension popup UI
├── services/           # API services (summarization)
├── config/             # Platform configurations
└── types/              # TypeScript type definitions
```

### Build Commands

- `npm run dev`: Development mode with hot reload
- `npm run build`: Production build
- `npm run preview`: Preview production build
- `npm run type-check`: TypeScript type checking

### Adding New Platforms

1. Add platform configuration to `src/config/platforms.ts`
2. Update DOM selectors for the new platform
3. Test content extraction with the new platform

## Troubleshooting

### Common Issues

1. **"Unsupported platform"**: Make sure you're on a supported LLM platform
2. **API errors**: Verify your API keys are correct and have sufficient credits
3. **Content extraction fails**: The platform may have updated their DOM structure

### Debug Mode

Enable Chrome's extension debugging:
1. Go to `chrome://extensions/`
2. Click "Inspect views: background page"
3. Check console for error messages

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see LICENSE file for details

## Support

For issues and feature requests, please open an issue on GitHub.

---

**Note**: This extension requires API keys for summarization functionality. The extension will not work without proper API configuration.



