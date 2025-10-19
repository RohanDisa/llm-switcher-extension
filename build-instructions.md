# Build Instructions

## Prerequisites
- Node.js (v16 or higher)
- npm or yarn

## Setup
1. Install dependencies:
   ```bash
   npm install
   ```

2. Build the extension:
   ```bash
   npm run build
   ```

## Loading in Browser

### Chrome
1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the `dist` folder (containing manifest.json)

### Edge
1. Open Edge and go to `edge://extensions/`
2. Enable "Developer mode" (toggle in left sidebar)
3. Click "Load unpacked"
4. Select the `dist` folder (containing manifest.json)

## Configuration
1. Click the extension icon in the browser toolbar
2. Go to Settings tab
3. Add your API keys:
   - OpenAI API Key (get from https://platform.openai.com/api-keys)
   - Groq API Key (get from https://console.groq.com/keys)

## Usage
1. Navigate to a supported LLM platform (ChatGPT, Claude, or Gemini)
2. Start a conversation
3. Click the extension icon and select "Summarize & Switch"
4. Choose your target platform
5. Copy and paste the summary into the new platform

## Troubleshooting
- Make sure you're on a supported platform (ChatGPT, Claude, or Gemini)
- Verify your API keys are correct and have sufficient credits
- Check the browser console for any error messages
