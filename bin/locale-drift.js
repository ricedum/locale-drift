#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { check } from '../src/check.js';

const usage = `Usage: locale-drift [--source <path>] [--base <git-ref>]

  --source  Source JSON path relative to the repository root (default: locales/en.json)
  --base    Git ref used to find the common ancestor (default: origin/main)
  --help    Show this help`;

try {
  const { values } = parseArgs({
    options: {
      source: { type: 'string', default: 'locales/en.json' },
      base: { type: 'string', default: 'origin/main' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(usage);
  } else {
    const { source, findings } = await check(process.cwd(), values);
    if (findings.length === 0) {
      console.log('No new translation keys are missing.');
    } else {
      for (const { file, key } of findings) {
        console.log(`${file}  Missing key: ${key} (added in ${source})`);
      }
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(`locale-drift: ${error.message}`);
  process.exitCode = 2;
}
