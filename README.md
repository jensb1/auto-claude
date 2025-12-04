# TermClaude

A TypeScript application that runs Claude in a virtual terminal and logs all output to disk.

## Features

- Spawns Claude in a pseudo-terminal using `node-pty`
- Properly handles ANSI escape sequences and terminal animations
- Logs output to `session.txt` every 1 second
- Strips ANSI color codes from logged output
- Full interactive terminal support (stdin/stdout passthrough)
- Automatic terminal resize handling
- **Auto-steering**: Stream-based idle detection automatically responds to prompts
  - Choice prompts (❯): Navigates with arrow keys and selects option
  - Waiting prompts (>): Types "continue" to keep Claude working

## Installation

```bash
npm install
```

## Usage

Run the application:

```bash
npm start
```

This will:
1. Start Claude in a virtual terminal
2. Display the interactive Claude session in your terminal
3. Log all output (with ANSI codes stripped) to `session.txt` every 1 second

## How It Works

### Terminal Emulation
- `node-pty`: Creates a pseudo-terminal to spawn Claude with proper terminal emulation
- `@xterm/headless`: Maintains terminal screen state, handling cursor movements and animations
- Screen buffer extraction: Reads the actual rendered terminal content (no duplicates from cursor movements)

The headless terminal emulator processes all ANSI escape sequences (cursor movements, clears, etc.) and maintains the actual screen state, ensuring the log file captures clean text without control sequences or duplicate lines.

### Auto-Steering (Stream-Based Idle Detection)

The auto-steering system monitors the PTY data stream in real-time:

1. **Activity Monitoring**: Every time data arrives from Claude, an idle timer is reset
2. **Idle Detection**: When no data arrives for 2 seconds, the system knows Claude is waiting for input
3. **Prompt Classification**: Checks the terminal screen state to determine prompt type:
   - **Choice prompts** (with ❯ indicator): Interactive menu selections
   - **Waiting prompts** (> prompt): Text input for continuing work
4. **Automated Response**:
   - **Choice prompts**: Sends arrow keys (↓) to navigate + Enter to select
   - **Waiting prompts**: Types "continue" character-by-character (simulating real typing) + Enter

**Key Implementation Detail**: Characters are sent individually with 10ms delays between them to simulate human typing, which is required for proper input processing in raw terminal mode.

## Output

All output is logged to `session.txt` in the current directory. The file is:
- Cleared on startup
- Overwritten every 1 second with the current screen state
- Stripped of all ANSI color and control codes
- Contains only the actual rendered text (no duplicates from cursor movements)

## Auto-Steering Configuration

The application can automatically detect and respond to Claude's choice prompts. You can configure this behavior in `index.ts`:

### Default Configuration (Always choose option 1)
```typescript
new ClaudeTerminalLogger('session.txt', {
  enabled: true,
  defaultChoice: 1
});
```

### Custom Decision Logic
```typescript
new ClaudeTerminalLogger('session.txt', {
  enabled: true,
  defaultChoice: 1,
  decisionCallback: (choices: string[], screenContent: string) => {
    // Example: Always choose "Yes" if available
    for (let i = 0; i < choices.length; i++) {
      if (choices[i].toLowerCase().includes('yes')) {
        return i + 1; // Return 1-based index
      }
    }
    return 1; // Default to first choice
  }
});
```

### Disable Auto-Steering
```typescript
new ClaudeTerminalLogger('session.txt', {
  enabled: false,
  defaultChoice: 1
});
```

### Prompt Types Detected

**Choice Prompts** (Interactive Menu):
```
Do you want to create example.txt?
❯ 1. Yes
  2. Yes, allow all edits during this session (shift+tab)
  3. No, and tell Claude what to do differently (esc)
```
Response: Sends arrow keys to navigate + Enter to confirm

**Waiting Prompts** (Continue):
```
────────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────────
```
Response: Types "continue" + Enter to keep Claude working

## Development

Build the TypeScript:
```bash
npm run build
```

Run with auto-reload:
```bash
npm run dev
```
