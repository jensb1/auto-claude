import * as pty from 'node-pty';
import * as fs from 'fs';
import * as path from 'path';
import { Terminal } from '@xterm/headless';

interface ChoiceDetectorConfig {
  enabled: boolean;
  defaultChoice: number; // 1-based index (1, 2, 3)
  decisionCallback?: (choices: string[], screenContent: string) => number;
}

class ClaudeTerminalLogger {
  private ptyProcess: pty.IPty;
  private terminal: Terminal;
  private logFile: string;
  private logInterval: NodeJS.Timeout | null = null;
  private lastLoggedContent: string = '';
  private choiceDetector: ChoiceDetectorConfig;
  private lastDetectedChoice: string = '';
  private autoResponseDelay: number = 500; // ms to wait before auto-responding
  private idleTimeout: NodeJS.Timeout | null = null;
  private idleThreshold: number = 2000; // 2 seconds of no data = idle

  constructor(
    logFilePath: string = 'session.txt',
    choiceDetector: ChoiceDetectorConfig = { enabled: true, defaultChoice: 1 }
  ) {
    this.logFile = path.resolve(logFilePath);
    this.choiceDetector = choiceDetector;

    // Initialize log file
    fs.writeFileSync(this.logFile, '', 'utf8');

    // Create a headless terminal emulator to track screen state
    this.terminal = new Terminal({
      cols: 120,
      rows: 40,
      allowProposedApi: true
    });

    // Spawn Claude in a pseudo-terminal
    this.ptyProcess = pty.spawn('claude', [], {
      name: 'xterm-256color',
      cols: 120,
      rows: 40,
      cwd: process.cwd(),
      env: process.env as { [key: string]: string }
    });

    this.setupHandlers();
    this.startLogging();
  }

  private setupHandlers(): void {
    // Capture all output from the PTY
    this.ptyProcess.onData((data: string) => {
      // Write raw output to stdout (with ANSI codes for viewing)
      process.stdout.write(data);

      // Write to the headless terminal emulator to track screen state
      this.terminal.write(data);

      // Reset idle timer - data is flowing, Claude is active
      this.resetIdleTimer();
    });

    this.ptyProcess.onExit(({ exitCode, signal }) => {
      console.log(`\n\nClaude process exited with code ${exitCode} and signal ${signal}`);
      this.stopLogging();
      process.exit(exitCode);
    });

    // Forward stdin to the PTY
    process.stdin.setRawMode(true);
    process.stdin.on('data', (data: Buffer) => {
      this.ptyProcess.write(data.toString());
    });

    // Handle terminal resize
    process.stdout.on('resize', () => {
      const { columns, rows } = process.stdout;
      if (columns && rows) {
        this.ptyProcess.resize(columns, rows);
        this.terminal.resize(columns, rows);
      }
    });

    // Cleanup on process exit
    process.on('exit', () => {
      this.cleanup();
    });

    process.on('SIGINT', () => {
      this.cleanup();
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      this.cleanup();
      process.exit(0);
    });
  }

  private startLogging(): void {
    // Log to file every 1 second
    this.logInterval = setInterval(() => {
      this.writeLog();
    }, 1000);
  }

  private stopLogging(): void {
    if (this.logInterval) {
      clearInterval(this.logInterval);
      this.logInterval = null;
    }
    // Write final log
    this.writeLog();
  }

  private getScreenContent(): string {
    const buffer = this.terminal.buffer.active;
    const lines: string[] = [];

    // Read all lines from the terminal buffer
    for (let i = 0; i < buffer.length; i++) {
      const line = buffer.getLine(i);
      if (line) {
        // Translate the line to a string, which strips ANSI codes
        lines.push(line.translateToString(true));
      }
    }

    return lines.join('\n');
  }

  private detectChoices(content: string): { detected: boolean; choices: string[]; question: string } | null {
    // Only detect interactive choice prompts with the ❯ indicator
    // This prevents false positives from numbered lists in Claude's responses

    const lines = content.split('\n').filter(line => line.length > 0);

    // Look for the selected choice indicator (❯)
    const selectedLineIndex = lines.findIndex(line => line.trim().startsWith('❯'));

    if (selectedLineIndex === -1) {
      // No interactive prompt found
      return null;
    }

    // Pattern for choice lines: optional ❯, spaces, number, dot, text
    const choicePattern = /^\s*❯?\s*(\d+)\.\s+(.+)$/;
    const choices: string[] = [];
    let questionLine = '';

    // Work backwards from the selected line to find the question
    for (let i = selectedLineIndex - 1; i >= Math.max(0, selectedLineIndex - 10); i--) {
      const line = lines[i].trim();
      if (line.includes('?')) {
        questionLine = line;
        break;
      }
    }

    // Collect all choice lines starting from the selected line
    let consecutiveNonChoiceLines = 0;
    for (let i = selectedLineIndex; i < lines.length; i++) {
      const line = lines[i].trim();
      const match = line.match(choicePattern);

      if (match) {
        choices.push(match[2]); // match[2] is the choice text
        consecutiveNonChoiceLines = 0;
      } else {
        // Allow description lines and navigation hints
        const isDescriptionLine = lines[i].startsWith(' ') && !line.startsWith('❯');
        const isNavigationHint = line.toLowerCase().includes('enter') ||
                                 line.toLowerCase().includes('tab') ||
                                 line.toLowerCase().includes('arrow') ||
                                 line.toLowerCase().includes('esc');

        if (!isDescriptionLine && !isNavigationHint) {
          consecutiveNonChoiceLines++;
          if (consecutiveNonChoiceLines >= 2) {
            break;
          }
        } else {
          consecutiveNonChoiceLines = 0;
        }
      }
    }

    if (choices.length >= 2) {
      return {
        detected: true,
        choices,
        question: questionLine
      };
    }

    return null;
  }

  private resetIdleTimer(): void {
    // Clear existing timer
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
    }

    // Set new timer - if no data for idleThreshold ms, Claude is idle
    this.idleTimeout = setTimeout(() => {
      this.onIdle();
    }, this.idleThreshold);
  }

  private onIdle(): void {
    // Called when PTY stream has been idle for idleThreshold ms
    if (!this.choiceDetector.enabled) {
      return;
    }

    console.error('\n[AUTO-STEER] Stream idle detected, checking screen state...');

    const content = this.getScreenContent();
    const detection = this.detectChoices(content);

    if (detection && detection.detected) {
      // Choice prompt detected
      this.handleChoicePrompt(detection, content);
    } else if (this.detectWaitingPrompt(content)) {
      // Waiting for input
      this.handleWaitingPrompt();
    }
  }

  private detectWaitingPrompt(content: string): boolean {
    // Detect if Claude is waiting at the input prompt (> at the end)
    const lines = content.split('\n');
    if (lines.length === 0) return false;

    // Check last 10 lines for the prompt (increased range to handle footer text)
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 10); i--) {
      const line = lines[i].trim();
      if (line === '>' || line.match(/^>\s*$/)) {
        return true;
      }
    }
    return false;
  }

  private handleWaitingPrompt(): void {
    const promptId = 'waiting_for_input';
    if (promptId !== this.lastDetectedChoice) {
      this.lastDetectedChoice = promptId;
      console.error('[AUTO-STEER] Detected waiting prompt, sending "continue"');

      setTimeout(() => {
        // Try sending characters individually with a delay
        const text = 'continue';
        for (let i = 0; i < text.length; i++) {
          setTimeout(() => {
            this.ptyProcess.write(text[i]);
          }, i * 10);
        }

        // Then send Enter after all characters
        setTimeout(() => {
          this.ptyProcess.write('\r');
          console.error('[AUTO-STEER] Sent "continue" + \\r\n');
        }, text.length * 10 + 50);

        // Clear after 5 seconds
        setTimeout(() => {
          if (this.lastDetectedChoice === promptId) {
            this.lastDetectedChoice = '';
          }
        }, 5000);
      }, this.autoResponseDelay);
    }
  }

  private handleChoicePrompt(detection: { detected: boolean; choices: string[]; question: string }, content: string): void {
    const choiceId = detection.question + detection.choices.join('|');

    // Only respond if this is a new choice (avoid repeated responses)
    if (choiceId !== this.lastDetectedChoice) {
      console.error(`\n[AUTO-STEER] Detected: ${detection.question}`);
      console.error(`[AUTO-STEER] Choices: ${detection.choices.length}`);

      // Determine which choice to make
      let selectedChoice = this.choiceDetector.defaultChoice;

      if (this.choiceDetector.decisionCallback) {
        selectedChoice = this.choiceDetector.decisionCallback(detection.choices, content);
      }

      // Ensure choice is within valid range
      selectedChoice = Math.max(1, Math.min(selectedChoice, detection.choices.length));

      console.error(`[AUTO-STEER] Selecting: ${selectedChoice}`);

      // Send the choice after a short delay
      setTimeout(() => {
        const arrowDowns = selectedChoice - 1;
        console.error(`[AUTO-STEER] Sending ${arrowDowns} arrows + Enter`);

        // Send down arrows with slight delays to navigate
        let delay = 0;
        for (let i = 0; i < arrowDowns; i++) {
          setTimeout(() => {
            this.ptyProcess.write('\x1b[B');
          }, delay);
          delay += 50;
        }

        // Send Enter to confirm selection
        setTimeout(() => {
          this.ptyProcess.write('\r');
          console.error(`[AUTO-STEER] Enter sent\n`);

          // Mark as handled
          this.lastDetectedChoice = choiceId;

          // Clear after 5 seconds
          setTimeout(() => {
            if (this.lastDetectedChoice === choiceId) {
              this.lastDetectedChoice = '';
            }
          }, 5000);
        }, delay + 50);
      }, this.autoResponseDelay);
    } else {
      console.error(`[AUTO-STEER] Skipping duplicate`);
    }
  }

  private writeLog(): void {
    const content = this.getScreenContent();

    // Only write if content has changed since last log
    if (content !== this.lastLoggedContent) {
      // Overwrite the log file with current screen state
      fs.writeFileSync(this.logFile, content, 'utf8');
      this.lastLoggedContent = content;
    }
  }

  private cleanup(): void {
    this.stopLogging();
    if (this.idleTimeout) {
      clearTimeout(this.idleTimeout);
    }
    if (this.ptyProcess) {
      this.ptyProcess.kill();
    }
    if (this.terminal) {
      this.terminal.dispose();
    }
    if (process.stdin.isTTY && process.stdin.setRawMode) {
      process.stdin.setRawMode(false);
    }
  }
}

// Start the logger
console.log('Starting Claude in virtual terminal...');
console.log('Output will be logged to session.txt every second');
console.log('Auto-steering is ENABLED - will automatically respond to prompts\n');

// Example 1: Simple auto-steer with default choice (always select option 1)
new ClaudeTerminalLogger('session.txt', {
  enabled: true,
  defaultChoice: 1
});

// Example 2: Custom decision logic
// new ClaudeTerminalLogger('session.txt', {
//   enabled: true,
//   defaultChoice: 1,
//   decisionCallback: (choices: string[], screenContent: string) => {
//     // Custom logic to decide which choice to make
//     // For example, always choose "Yes" if available
//     for (let i = 0; i < choices.length; i++) {
//       if (choices[i].toLowerCase().includes('yes')) {
//         return i + 1; // Return 1-based index
//       }
//     }
//     return 1; // Default to first choice
//   }
// });

// Example 3: Disable auto-steering (manual mode)
// new ClaudeTerminalLogger('session.txt', {
//   enabled: false,
//   defaultChoice: 1
// });
