import { execFile } from 'node:child_process';
import { readFile, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

async function git(cwd, args, context) {
  try {
    const { stdout } = await exec('git', args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  } catch (error) {
    throw new Error(`${context} ${error.stderr?.trim() || error.message}`, { cause: error });
  }
}

function repoPath(root, path) {
  const local = relative(root, path);
  if (!local || local === '..' || local.startsWith(`..${sep}`) || isAbsolute(local)) {
    throw new Error('The source JSON must be a file inside the Git working tree.');
  }
  return local.split(sep).join('/');
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringKeys(text, file) {
  let document;
  try {
    document = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`Invalid JSON in ${file}.`);
  }
  if (!isObject(document)) throw new Error(`Expected a JSON object in ${file}.`);

  const keys = new Map();
  const objects = [{ value: document, path: [] }];
  while (objects.length > 0) {
    const { value, path } = objects.pop();
    for (const [name, child] of Object.entries(value)) {
      const childPath = [...path, name];
      if (typeof child === 'string') {
        keys.set(JSON.stringify(childPath), childPath);
      } else if (isObject(child)) {
        objects.push({ value: child, path: childPath });
      }
    }
  }
  return keys;
}

function displayKey(path) {
  return path.reduce((label, part) => {
    if (/^[\p{L}\p{N}_-]+$/u.test(part)) return label ? `${label}.${part}` : part;
    return `${label}[${JSON.stringify(part)}]`;
  }, '');
}

export async function check(cwd, { source, base }) {
  const root = await realpath((await git(cwd, ['rev-parse', '--show-toplevel'], 'Run inside a Git working tree.')).replace(/\r?\n$/, ''));
  if (isAbsolute(source) || !source.toLowerCase().endsWith('.json')) {
    throw new Error('--source must be a repository-relative path to a .json file.');
  }
  const requestedSource = resolve(root, source);
  repoPath(root, requestedSource);
  const sourceFile = await realpath(requestedSource);
  const sourcePath = repoPath(root, sourceFile);
  const directory = dirname(sourceFile);
  const entries = await readdir(directory, { withFileTypes: true });
  const localeNames = entries.filter((entry) => entry.isFile() && entry.name !== basename(sourceFile) && /\.json$/i.test(entry.name))
    .map((entry) => entry.name).sort();
  if (localeNames.length === 0) throw new Error(`No sibling JSON locale files found next to ${sourcePath}.`);

  const target = (await git(root, ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`],
    `Cannot resolve base ${JSON.stringify(base)}. Fetch the ref or pass --base <ref>.`)).trim();
  const ancestor = (await git(root, ['merge-base', 'HEAD', target],
    'Cannot find a common ancestor. Fetch more Git history and try again.')).trim();
  const baselineEntry = await git(root, ['--literal-pathspecs', 'ls-tree', '--name-only', ancestor, '--', sourcePath],
    'Cannot inspect the base commit.');
  const oldKeys = baselineEntry
    ? stringKeys(await git(root, ['show', `${ancestor}:${sourcePath}`], 'Cannot read the base source JSON.'), `${sourcePath} at the merge base`)
    : new Map();
  const newKeys = stringKeys(await readFile(sourceFile, 'utf8'), sourcePath);
  const addedKeys = [...newKeys].filter(([id]) => !oldKeys.has(id));
  if (addedKeys.length === 0) return { source: sourcePath, findings: [] };

  const findings = [];
  for (const name of localeNames) {
    const file = join(directory, name);
    const path = repoPath(root, file);
    const keys = stringKeys(await readFile(file, 'utf8'), path);
    const missing = addedKeys.filter(([id]) => !keys.has(id)).map(([, key]) => displayKey(key)).sort();
    findings.push(...missing.map((key) => ({ file: path, key })));
  }

  return { source: sourcePath, findings };
}
