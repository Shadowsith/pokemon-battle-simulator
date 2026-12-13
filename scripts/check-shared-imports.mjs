#!/usr/bin/env node
/**
 * Guard for the "shared code stays framework-free" rule of the online-server
 * plan (decision D1, OS-RULES rule 2). Walks the shared roots and fails on
 * forbidden imports and browser globals so the dedicated server can bundle
 * the shared code in Node.
 *
 * Allow-list (the only Angular shared code may touch):
 *   `@angular/core`, named imports of exactly:
 *   signal, computed, Injectable, Signal, WritableSignal
 *
 * Exclusions (OS-RULES rule 2, plus one repo reality, see below):
 *   src/app/core/multiplayer/session.service.ts
 *   src/app/core/multiplayer/lan-transport.ts
 *   src/app/core/multiplayer/web-host.ts
 *   src/app/core/multiplayer/client-session.ts   (web-guest client session;
 *     sibling of web-host.ts - uses document/sessionStorage, never runs on
 *     the server; reported to the lead in REPORT-OS-W1-A.md)
 *   every *.plugin.ts and *.spec.ts file
 *
 * Forbidden: any other `@angular/*` module, every `@capacitor/*` / `@ionic/*`
 * import, and the globals document, window, localStorage, sessionStorage
 * (word match outside comments / strings, plus bracket-string access via
 * `globalThis['document']` / `` self[`window`] ``). Dynamic `import()` with a
 * non-literal specifier (backtick template, variable, …) is a violation, as
 * is an import statement that does not start its line.
 *
 * Exit 0 with a summary line when clean, exit 1 with one
 * `file:line: reason` line per violation otherwise.
 * `--self-test` builds a fixture tree in os.tmpdir() covering every new
 * violation form, runs the same checks against it, and exits 0 when all
 * forms are flagged (the fixture is deleted afterwards).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Shared roots of OS-RULES rule 2 (scanned recursively for `.ts` files). */
const SHARED_ROOTS = [
  'src/app/core/battle',
  'src/app/core/multiplayer',
  'src/app/core/minigames',
  'src/app/core/cups',
  'src/app/core/models',
];

/** Files that may use the full client framework (OS-RULES rule 2). */
const EXCLUDED_FILES = new Set([
  'src/app/core/multiplayer/session.service.ts',
  'src/app/core/multiplayer/lan-transport.ts',
  'src/app/core/multiplayer/web-host.ts',
  'src/app/core/multiplayer/client-session.ts',
]);

/** File name patterns excluded from the check (OS-RULES rule 2). */
const EXCLUDED_NAME_PATTERNS = [/\.spec\.ts$/, /\.plugin\.ts$/];

/** The only Angular module shared code may import (plan decision D1). */
const ALLOWED_ANGULAR_MODULE = '@angular/core';

/** The only symbols that may be imported from the allowed Angular module. */
const ALLOWED_ANGULAR_SYMBOLS = new Set([
  'signal',
  'computed',
  'Injectable',
  'Signal',
  'WritableSignal',
]);

/** Module prefixes that never appear in shared code (client-only plugins). */
const FORBIDDEN_MODULE_PREFIXES = ['@capacitor/', '@ionic/'];

/** Browser globals that never exist in the Node server process. */
const FORBIDDEN_GLOBALS = ['document', 'window', 'localStorage', 'sessionStorage'];

/** Collects every `.ts` file under `dir`, relative to `rootDir`. */
function collectTsFiles(dir, rootDir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(full, rootDir, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      out.push(path.relative(rootDir, full));
    }
  }
  return out;
}

/** True when the file is excluded from the check by rule 2. */
function isExcluded(relFile) {
  const base = path.basename(relFile);
  return EXCLUDED_FILES.has(relFile) || EXCLUDED_NAME_PATTERNS.some((p) => p.test(base));
}

/**
 * One state machine pass over the source, line by line, producing two
 * stripped copies (one per output line, so positions keep their line
 * numbers): `keepStrings` blanks only comments (module specifiers stay
 * readable for the import scan), `dropStrings` blanks comments and string
 * contents (the globals scan must not match words inside strings).
 */
function stripLines(source, keepStrings) {
  const lines = source.split('\n');
  const out = lines.map(() => '');
  let mode = 'code'; // 'code' | 'block-comment' | "'" | '"' | '`'
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let stripped = '';
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      const next = line[j + 1];
      if (mode === 'code') {
        if (ch === '/' && next === '/') {
          break; // rest of the line is a comment
        }
        if (ch === '/' && next === '*') {
          mode = 'block-comment';
          j++;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
          mode = ch;
          stripped += keepStrings ? ch : ' ';
          continue;
        }
        stripped += ch;
      } else if (mode === 'block-comment') {
        if (ch === '*' && next === '/') {
          mode = 'code';
          j++;
        }
      } else {
        // inside a string: skip escaped characters, end on the opening quote
        if (ch === '\\') {
          j++;
        } else if (ch === mode) {
          mode = 'code';
          stripped += keepStrings ? ch : ' ';
        } else if (keepStrings) {
          stripped += ch;
        }
      }
    }
    out[i] = stripped;
  }
  return out;
}

/**
 * The named symbols of an import clause, e.g. `{ a, type B as C }` →
 * ['a', 'B']. Returns null when the clause has no braces (default,
 * namespace or side-effect import).
 */
function namedSymbols(clause) {
  const braces = /\{([^}]*)\}/.exec(clause);
  if (!braces) return null;
  return braces[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => part.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim())
    .filter((part) => part.length > 0);
}

/** Records a module violation against the allow-list of this script. */
function checkModule(violations, line, kind, module, clause) {
  if (module.startsWith('@angular/')) {
    if (module !== ALLOWED_ANGULAR_MODULE) {
      violations.push({ line, reason: `${kind} of Angular module '${module}' is not allowed in shared code` });
      return;
    }
    const symbols = clause === null ? null : namedSymbols(clause);
    if (!symbols) {
      violations.push({ line, reason: `${kind} of '${module}' without a named import list (only ${[...ALLOWED_ANGULAR_SYMBOLS].join(', ')} are allowed)` });
      return;
    }
    for (const symbol of symbols) {
      if (!ALLOWED_ANGULAR_SYMBOLS.has(symbol)) {
        violations.push({ line, reason: `'${symbol}' from '${module}' is not in the shared-code allow-list (${[...ALLOWED_ANGULAR_SYMBOLS].join(', ')})` });
      }
    }
    return;
  }
  for (const prefix of FORBIDDEN_MODULE_PREFIXES) {
    if (module.startsWith(prefix)) {
      violations.push({ line, reason: `${kind} of client-only module '${module}' is not allowed in shared code` });
    }
  }
}

/**
 * Import violations of one file's source: forbidden modules and any
 * `@angular/*` import that is not an allowed named import of
 * `@angular/core`. Static imports (also multi-line), re-exports,
 * side-effect imports and dynamic `import()` calls all count.
 */
function importViolations(source) {
  const violations = [];
  const lines = stripLines(source, true);

  const fromRe = /from\s*['"]([^'"]+)['"]/;
  const joined = lines.join('\n');
  for (const v of dynamicImportViolations(joined)) {
    violations.push(v);
  }

  // Statements that can carry a `from` clause. `export class/function/const`
  // etc. never do, so they must not open a statement buffer.
  const opensStatement = (line) => /^\s*import\b/.test(line) || /^\s*export\s+(?:type\s+)?(?:\{|type\b|\*)/.test(line);

  let buffer = null; // { start: <line index>, text: '' }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (buffer) {
      buffer.text += `\n${line}`;
      const from = fromRe.exec(buffer.text);
      if (from) {
        checkModule(violations, buffer.start + 1, buffer.text.trim().startsWith('export') ? 're-export' : 'import', from[1], buffer.text);
        buffer = null;
      } else if (buffer.text.includes(';')) {
        buffer = null; // a statement ended without a from clause
      }
      continue;
    }
    const sideEffect = /^\s*import\s*['"]([^'"]+)['"]/.exec(line);
    if (sideEffect) {
      checkModule(violations, i + 1, 'side-effect import', sideEffect[1], null);
      continue;
    }
    if (opensStatement(line)) {
      const from = fromRe.exec(line);
      if (from) {
        checkModule(violations, i + 1, line.trim().startsWith('export') ? 're-export' : 'import', from[1], line);
      } else {
        buffer = { start: i, text: line };
      }
    }
  }
  return violations;
}

/**
 * Dynamic `import(...)` calls in the keepStrings source (specifiers readable):
 * a single/double-quoted literal goes through the module allow-list, while a
 * backtick template or any other non-literal specifier (variable,
 * concatenation, …) is a violation in shared code. The argument is scanned
 * character by character so `)` inside the specifier does not end the call.
 */
function dynamicImportViolations(joined) {
  const violations = [];
  const lineOf = (index) => joined.slice(0, index).split('\n').length;
  const re = /\bimport\s*\(/g;
  let match;
  while ((match = re.exec(joined)) !== null) {
    let i = match.index + match[0].length;
    let depth = 1;
    let quote = null;
    let arg = '';
    while (i < joined.length && depth > 0) {
      const ch = joined[i];
      if (quote) {
        if (ch === '\\') {
          arg += ch + (joined[i + 1] ?? '');
          i += 2;
          continue;
        }
        arg += ch;
        if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        quote = ch;
        arg += ch;
        i++;
        continue;
      }
      if (ch === '(') depth++;
      if (ch === ')') {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
      arg += ch;
      i++;
    }
    const line = lineOf(match.index);
    const trimmed = arg.trim();
    const isPlainLiteral =
      trimmed.length >= 2 &&
      (trimmed[0] === "'" || trimmed[0] === '"') &&
      trimmed.endsWith(trimmed[0]) &&
      !trimmed.slice(1, -1).includes(trimmed[0]) &&
      !trimmed.slice(1, -1).includes('\\');
    if (isPlainLiteral) {
      checkModule(violations, line, 'dynamic import', trimmed.slice(1, -1), null);
    } else {
      violations.push({ line, reason: 'dynamic import with a non-literal specifier is not allowed in shared code' });
    }
  }
  return violations;
}

/**
 * Bracket-string access to a forbidden global (`globalThis['document']`,
 * `` self[`window`] ``): the global name sits inside a string, so the plain
 * word-match scan misses it; string contents are still readable here.
 */
function bracketGlobalViolations(source) {
  const violations = [];
  const lines = stripLines(source, true);
  const re = /\b(?:globalThis|self)\s*\[\s*(['"`])(document|window|localStorage|sessionStorage)\1\s*\]/g;
  for (let i = 0; i < lines.length; i++) {
    let match;
    while ((match = re.exec(lines[i])) !== null) {
      violations.push({ line: i + 1, reason: `bracket-string access to forbidden global '${match[2]}' in shared code` });
    }
  }
  return violations;
}

/**
 * Import statements that do not start their line (e.g.
 * `foo(); import '@capacitor/core';`). Scanned on the dropStrings copy so
 * comments and string contents cannot match; dynamic `import(` and
 * `import.meta` are not statements and are handled elsewhere.
 */
function midlineImportViolations(source) {
  const violations = [];
  const stripped = stripLines(source, false);
  const re = /\bimport\b/g;
  for (let i = 0; i < stripped.length; i++) {
    let match;
    while ((match = re.exec(stripped[i])) !== null) {
      if (stripped[i].slice(0, match.index).trim() === '') continue; // line start: handled by importViolations
      const next = stripped[i].slice(match.index + match[0].length).trimStart()[0];
      if (next === '(' || next === '.') continue; // dynamic import / import.meta
      violations.push({ line: i + 1, reason: 'import statement not at the start of its line' });
    }
  }
  return violations;
}

/** One line per forbidden global used as a word outside comments / strings. */
function globalViolations(source) {
  const violations = [];
  const stripped = stripLines(source, false);
  for (let i = 0; i < stripped.length; i++) {
    for (const global of FORBIDDEN_GLOBALS) {
      const re = new RegExp(`\\b${global}\\b`, 'g');
      let match;
      while ((match = re.exec(stripped[i])) !== null) {
        violations.push({ line: i + 1, reason: `forbidden global '${global}' in shared code` });
      }
    }
  }
  return violations;
}

/**
 * Runs the guard against every shared root below `rootDir`. A shared root
 * that does not exist is a violation (not an ENOENT crash). Returns the
 * formatted violations plus file counts.
 */
function scan(rootDir) {
  const violations = [];
  const files = [];
  for (const root of SHARED_ROOTS) {
    const abs = path.join(rootDir, root);
    if (!existsSync(abs)) {
      violations.push(`${root}: shared root directory does not exist`);
      continue;
    }
    collectTsFiles(abs, rootDir, files);
  }
  files.sort();
  let checked = 0;
  for (const relFile of files) {
    if (isExcluded(relFile)) continue;
    checked++;
    const source = readFileSync(path.join(rootDir, relFile), 'utf8');
    for (const v of [
      ...importViolations(source), // includes dynamic import(...) checks
      ...bracketGlobalViolations(source),
      ...midlineImportViolations(source),
      ...globalViolations(source),
    ]) {
      violations.push(`${relFile}:${v.line}: ${v.reason}`);
    }
  }
  return { violations, checked, total: files.length };
}

/**
 * Fixture run: builds a small tree in os.tmpdir() with one file per new
 * violation form (plus allowed code that must not be flagged), runs
 * {@link scan} against it, then removes one root to cover the missing-root
 * case, and finally checks the real tree stays clean. Returns true when
 * every expectation holds.
 */
function selfTest() {
  const tmp = path.join(os.tmpdir(), `check-shared-imports-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    for (const root of SHARED_ROOTS) mkdirSync(path.join(tmp, root), { recursive: true });
    const fixture = path.join(tmp, 'src/app/core/battle/fixture.ts');
    writeFileSync(
      fixture,
      [
        "import { signal } from '@angular/core';", // allowed: must not be flagged
        'export const ok = signal(0);',
        'export async function load(m) { return import(m); }', // non-literal dynamic import
        'export const lazy = import(`@ionic/angular`);', // backtick dynamic import
        "export const doc = globalThis['document'];", // bracket-string global
        'export const win = self[`window`];', // bracket-string global via self + backtick
        "foo(); import '@capacitor/core';", // import not at line start
        '',
      ].join('\n'),
    );
    writeFileSync(path.join(tmp, 'src/app/core/models/clean.ts'), 'export const x = 1;\n');

    const fixtureRun = scan(tmp);
    const reasons = fixtureRun.violations.map((v) => v.replace(/^[^:]+:\d+: /, ''));
    const expect = (needle, count) => {
      const found = reasons.filter((r) => r.includes(needle)).length;
      if (found !== count) {
        console.log(`self-test: expected ${count} violation(s) containing '${needle}', found ${found}`);
        console.log(fixtureRun.violations.join('\n'));
        return false;
      }
      return true;
    };
    let ok = true;
    ok = expect('non-literal specifier', 2) && ok; // import(m) and import(`…`)
    ok = expect("forbidden global 'document'", 1) && ok;
    ok = expect("forbidden global 'window'", 1) && ok;
    ok = expect('not at the start of its line', 1) && ok;
    if (fixtureRun.violations.some((v) => v.includes('clean.ts') || v.includes('signal'))) {
      console.log('self-test: allowed code was flagged');
      ok = false;
    }

    // missing shared root must be a violation, not an ENOENT crash
    rmSync(path.join(tmp, 'src/app/core/cups'), { recursive: true, force: true });
    const missingRoot = scan(tmp);
    if (!missingRoot.violations.some((v) => v.includes('src/app/core/cups') && v.includes('does not exist'))) {
      console.log('self-test: missing shared root was not reported');
      ok = false;
    }

    // the real tree must stay clean
    const realRun = scan(repoRoot);
    if (realRun.violations.length !== 0) {
      console.log('self-test: real tree reported violations:');
      console.log(realRun.violations.join('\n'));
      ok = false;
    }
    return ok;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function main() {
  if (process.argv.includes('--self-test')) {
    const ok = selfTest();
    console.log(`check-shared-imports --self-test: ${ok ? 'PASS' : 'FAIL'}`);
    process.exitCode = ok ? 0 : 1;
    return;
  }
  const { violations, checked, total } = scan(repoRoot);
  if (violations.length) {
    for (const line of violations) console.log(line);
    console.log(`check-shared-imports: ${violations.length} violation(s) in ${checked} shared files`);
    process.exitCode = 1;
    return;
  }
  console.log(`check-shared-imports: clean (${checked} shared files, ${total - checked} excluded)`);
}

main();
