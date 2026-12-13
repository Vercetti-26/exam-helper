# Exam Helper

Exam Helper is an Electron app for studying with on-screen practice questions. It captures the display under your pointer and sends one screenshot to Gemini when you click **Analyze**. You can then open the answer when you’re ready.

## Setup

You need **Node.js 22.12 or newer**, npm, and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). Screen capture was tested on macOS.

### Clone and run

```bash
git clone https://github.com/Vercetti-26/exam-helper.git
cd exam-helper
npm ci
npm start
```

You can also download the repository ZIP from GitHub, extract it, and run `npm ci` followed by `npm start` inside the extracted folder. After initial setup, `npm start` is enough. The first start may download the Electron runtime.

### Set up Gemini and screen capture

1. Open Exam Helper and paste your Gemini key into **Gemini API key**. To share that key across all subjects, check **Use this key for all subjects** before clicking **Save subject**.
2. On macOS, if screen capture is denied, open **System Settings → Privacy & Security → Screen & System Audio Recording**. Allow the Electron app or the terminal that launched it, then quit and reopen Exam Helper.
3. Select **Python**, **Power BI**, **OS**, **DSA**, **Spring Boot Java**, or **All**. All mode chooses the answer format automatically.
4. Open a practice question and place the pointer on its display. Click **Analyze** or use the keyboard shortcut. Open the answer separately with **⌘⌥S** on Mac or **Ctrl+Alt+S** on Windows and Linux.

## Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Analyze the display under the pointer | `⌘⌥A` | `Ctrl+Alt+A` |
| Show or hide the answer | `⌘⌥S` | `Ctrl+Alt+S` |
| Show or hide subject settings | `⌘⌥O` | `Ctrl+Alt+O` |
| Hide both windows or restore them | `⌘⌥H` | `Ctrl+Alt+H` |
| Quit | `⌘⌥Q` | `Ctrl+Alt+Q` |

The app tries Gemini 3.5 Flash-Lite first and can fall back to Gemini 3.8 Flash when the primary model hits a quota limit, times out, or returns a service error. Check current quotas in [AI Studio](https://aistudio.google.com/rate-limit) and verify answers against your study material. DSA code preserves indentation and scrolls sideways when lines are long.

## Local data and screen sharing

Gemini keys are encrypted using Electron’s secure storage and saved in the app’s local user-data directory. On macOS, the profile is under `~/Library/Application Support/Natively Exam Assistant`. The app sends the screenshot to Google only when you request analysis. API keys belong in the app’s settings and should be kept out of Git.

The app requests window capture protection on macOS and Windows. Some macOS screen-sharing apps can still capture protected windows. To keep your desktop outside a Google Meet presentation, share a specific browser tab. [Electron capture protection](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable-macos-windows) · [Google Meet sharing options](https://support.google.com/meet/answer/9308856)

### Optional macOS Dock icon

Place a local `chrome-icon.png` beside `main.cjs` if you want to keep using a custom Dock icon. That file is ignored by Git. A fresh checkout uses Electron’s standard icon.
