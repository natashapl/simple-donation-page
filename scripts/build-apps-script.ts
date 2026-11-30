/**
 * Joins the Google Apps Script sources into the one file an owner pastes. Run
 * `npm run build:script` after changing anything in apps-script/src/.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** In the order they are read, though Apps Script shares one scope. */
export const PARTS = ['Parsers', 'Ledger', 'Sheet', 'Importer', 'Public', 'Menu'];

const folder = new URL('../apps-script/', import.meta.url);

export function buildScript(): string {
  const header = [
    '/**',
    ' * Donation tracking for the donation page, version 1.',
    ' *',
    ' * Paste this whole file into the Apps Script editor of an empty Google Sheet,',
    ' * together with appsscript.json. Instructions: docs/tracked-setup.md.',
    ' *',
    ' * Built from apps-script/src/ by "npm run build:script". Do not edit it here.',
    ' */',
    '',
  ].join('\n');
  const parts = PARTS.map((name) => {
    const source = readFileSync(new URL(`src/${name}.gs`, folder), 'utf8').replaceAll('\r\n', '\n');
    return `// ===== ${name} ${'='.repeat(70 - name.length)}\n\n${source.trim()}\n`;
  });
  return [header, ...parts].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('Code.gs', folder), buildScript());
  process.stdout.write('Wrote apps-script/Code.gs\n');
}
