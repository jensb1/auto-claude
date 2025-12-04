import * as fs from 'fs';
import * as path from 'path';

// Copy the detection logic from index.ts
function detectChoices(content: string): { detected: boolean; choices: string[]; question: string } | null {
  // Only detect interactive choice prompts with the ❯ indicator
  // This prevents false positives from numbered lists in Claude's responses

  const lines = content.split('\n').filter(line => line.length > 0);

  // Look for the selected choice indicator (❯)
  const selectedLineIndex = lines.findIndex(line => line.trim().startsWith('❯'));

  console.log(`Looking for ❯ indicator... found at line ${selectedLineIndex}`);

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

  console.log(`Question found: "${questionLine}"`);

  // Collect all choice lines starting from the selected line
  let consecutiveNonChoiceLines = 0;
  for (let i = selectedLineIndex; i < lines.length; i++) {
    const line = lines[i].trim();
    const match = line.match(choicePattern);

    if (match) {
      choices.push(match[2]); // match[2] is the choice text
      console.log(`  Choice ${choices.length}: "${match[2]}"`);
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

// Read the session file
const sessionPath = process.argv[2] || 'lisp/session.txt';
const content = fs.readFileSync(sessionPath, 'utf8');

console.log('='.repeat(80));
console.log('Testing choice detection on session file:', sessionPath);
console.log('='.repeat(80));
console.log('\nFile content length:', content.length, 'chars');
console.log('\n' + '='.repeat(80));

const result = detectChoices(content);

console.log('\n' + '='.repeat(80));
if (result && result.detected) {
  console.log('✅ DETECTION SUCCESSFUL!');
  console.log('\nQuestion:', result.question);
  console.log('\nChoices:');
  result.choices.forEach((choice, idx) => {
    console.log(`  ${idx + 1}. ${choice}`);
  });
  console.log('\nWould send: 0 arrow downs + Enter (selecting option 1)');
} else {
  console.log('❌ NO PROMPT DETECTED');
  console.log('\nLast 30 lines of content:');
  const lines = content.split('\n');
  lines.slice(-30).forEach((line, idx) => {
    console.log(`  ${lines.length - 30 + idx}: ${line}`);
  });
}
console.log('='.repeat(80));
