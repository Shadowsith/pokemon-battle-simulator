/**
 * Server logging (docs/multiplayer-server-concept.md, section Logging): one
 * pino root, one child logger per class. Line format
 * `[ts] [INFO] [Class.method] message k=v k=v`, produced by the built-in
 * pretty formatter; `LOG_FORMAT=json` switches to pino JSON lines with the
 * same fields. Tokens, resume tokens and teams are redacted as a safety net,
 * whatever the call site passes.
 */

import pino from 'pino';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFormat = 'pretty' | 'json';

/** Context fields of one log call (`err` gets pino's error serializer). */
export type LogCtx = Record<string, unknown>;

export interface LoggerOptions {
  /** Minimum level that is written; defaults to `info`. */
  level?: LogLevel;
  /** `pretty` (default) or `json` for log services. */
  format?: LogFormat;
  /** Line sink; defaults to stdout. Needs one `write(line: string)` method. */
  destination?: { write(line: string): void };
}

/** Keys that never appear in a log line, whatever a call site passes. */
const REDACT_PATHS = ['resumeToken', 'token', 'team', '*.resumeToken'];

/** Context keys redacted at any nesting depth before the object reaches pino. */
const SENSITIVE_KEYS = new Set(['resumeToken', 'token', 'team']);

/** Placeholder written instead of a sensitive value. */
const REDACTED = '[Redacted]';

/**
 * Deep-copies `value`, replacing every sensitive key at any depth with
 * `[Redacted]`. Cycle-safe (a `WeakMap` tracks visited objects) and never
 * mutates the caller's object; arrays and plain objects are recursed,
 * everything else (Error, class instances, …) is passed through untouched.
 */
function redactSensitive(value: unknown, seen: WeakMap<object, unknown> = new WeakMap()): unknown {
  if (Array.isArray(value)) {
    const cached = seen.get(value);
    if (cached !== undefined) return cached;
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const entry of value) copy.push(redactSensitive(entry, seen));
    return copy;
  }
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const cached = seen.get(value);
    if (cached !== undefined) return cached;
    const copy: Record<string, unknown> = {};
    seen.set(value, copy);
    for (const [key, entry] of Object.entries(value)) {
      copy[key] = SENSITIVE_KEYS.has(key) ? REDACTED : redactSensitive(entry, seen);
    }
    return copy;
  }
  return value;
}

const LEVEL_LABELS: Record<number, string> = {
  10: 'TRACE',
  20: 'DEBUG',
  30: 'INFO',
  40: 'WARN',
  50: 'ERROR',
  60: 'FATAL',
};

/** Keys that belong to the line structure itself, not to the context. */
const STRUCTURAL_KEYS = new Set(['level', 'time', 'cls', 'method', 'msg', 'err']);

/** One context value as `k=v`: bare when it is a single token, quoted otherwise. */
function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'string') {
    return /\s/.test(value) || value === '' ? JSON.stringify(value) : value;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * One pretty line: `[ts] [LEVEL] [Class.method] message k=v k=v`; for errors
 * the stack follows on indented lines.
 */
export function formatLogLine(log: Record<string, unknown>): string {
  const time = typeof log['time'] === 'string' ? log['time'] : new Date(Number(log['time'])).toISOString();
  const level = LEVEL_LABELS[Number(log['level'])] ?? String(log['level']);
  const cls = typeof log['cls'] === 'string' ? log['cls'] : '';
  const method = typeof log['method'] === 'string' ? log['method'] : '';
  const where = cls || method ? `[${cls && method ? `${cls}.${method}` : cls || method}] ` : '';
  const message = typeof log['msg'] === 'string' ? log['msg'] : '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(log)) {
    if (STRUCTURAL_KEYS.has(key) || value === undefined) continue;
    parts.push(`${key}=${formatValue(value)}`);
  }
  let line = `[${time}] [${level}] ${where}${message}`;
  if (parts.length > 0) line += ` ${parts.join(' ')}`;
  const err = log['err'];
  if (err && typeof err === 'object' && typeof (err as { stack?: unknown })['stack'] === 'string') {
    const e = err as { message?: unknown; stack: string };
    const head = typeof e['message'] === 'string' ? `${e['message']}` : '';
    line += `\n    ${head}`;
    line += `\n    ${e['stack'].split('\n').slice(1).join('\n    ')}`;
  }
  return line;
}

/** A stream pino can write to that formats each JSON line with {@link formatLogLine}. */
class PrettyDestination {
  constructor(private readonly out: { write(line: string): void }) {}

  write(chunk: string): void {
    let log: Record<string, unknown>;
    try {
      log = JSON.parse(chunk) as Record<string, unknown>;
    } catch {
      this.out.write(chunk.endsWith('\n') ? chunk : `${chunk}\n`);
      return;
    }
    this.out.write(`${formatLogLine(log)}\n`);
  }
}

/** Creates the process-wide pino root logger. */
export function createRootLogger(options: LoggerOptions = {}): pino.Logger {
  const level = options.level ?? 'info';
  const destination = options.destination ?? process.stdout;
  const stream =
    options.format === 'json' ? destination : new PrettyDestination(destination);
  return pino(
    {
      level,
      redact: { paths: REDACT_PATHS },
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    stream as unknown as pino.DestinationStream,
  );
}

let rootLogger: pino.Logger | undefined;

/** Sets the logger `ServerLogger.for` uses; `main` calls this once at startup. */
export function setRootLogger(logger: pino.Logger): void {
  rootLogger = logger;
}

function defaultRoot(): pino.Logger {
  rootLogger ??= createRootLogger();
  return rootLogger;
}

/** Class name part of `[Class.method]`. */
function className(cls: string | { name?: string }): string {
  return typeof cls === 'string' ? cls : (cls.name ?? 'Object');
}

/**
 * One class's logger: `ServerLogger.for('Room')` returns a pino child bound
 * to `{ cls }`; every call passes the method name explicitly (never read from
 * a stack trace, which breaks with bundling).
 */
export class ServerLogger {
  private readonly child: pino.Logger;

  private constructor(cls: string, root: pino.Logger) {
    this.child = root.child({ cls });
  }

  /** Logger of one class; `root` overrides the process root (tests). */
  static for(cls: string | { name?: string }, root?: pino.Logger): ServerLogger {
    return new ServerLogger(className(cls), root ?? defaultRoot());
  }

  info(method: string, msg: string, ctx?: LogCtx): void {
    this.child.info({ method, ...redactSensitive(ctx) as LogCtx }, msg);
  }

  warn(method: string, msg: string, ctx?: LogCtx): void {
    this.child.warn({ method, ...redactSensitive(ctx) as LogCtx }, msg);
  }

  debug(method: string, msg: string, ctx?: LogCtx): void {
    this.child.debug({ method, ...redactSensitive(ctx) as LogCtx }, msg);
  }

  error(method: string, msg: string, ctx?: LogCtx): void {
    this.child.error({ method, ...redactSensitive(ctx) as LogCtx }, msg);
  }
}
