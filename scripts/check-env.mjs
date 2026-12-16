#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const requiredExamples = [
  '.env.example',
  'apps/api/.env.example',
  'apps/worker/.env.example',
  'apps/web/.env.example',
];

let missing = false;
for (const relPath of requiredExamples) {
  const fullPath = resolve(process.cwd(), relPath);
  if (!existsSync(fullPath)) {
    console.error(`Missing template file: ${relPath}`);
    missing = true;
  }
}

if (missing) {
  process.exit(1);
}

console.log('All VyaparSetu environment templates are present.');
