import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomic } from './store.mjs';
import { notePrompt } from './agents/prompt.mjs';

function fenced(content) {
  const longest = Math.max(2, ...(content.match(/`+/g) || []).map(run => run.length));
  const delim = '`'.repeat(longest + 1);
  return delim + 'text\n' + content + '\n' + delim;
}

export async function exportNotes(store, notes, breakpoints) {
  const folder = path.join(store.dir, 'exports', new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8));
  await mkdir(path.join(folder, 'shots'), { recursive: true, mode: 0o700 });
  const sections = ['# Niro annotations', new Date().toISOString()];
  for (const [index, note] of notes.entries()) {
    sections.push('## ' + (index + 1) + '. ' + note.kind, 'Status: ' + note.status);
    if (note.shot) {
      await atomic(path.join(folder, 'shots', note.shot), await store.shot(note.shot));
      sections.push('![Screenshot](shots/' + note.shot + ')');
    }
    sections.push('### Agent prompt', fenced(notePrompt(note, breakpoints)));
  }
  const file = path.join(folder, 'notes.md');
  await atomic(file, sections.join('\n\n') + '\n');
  return file;
}
