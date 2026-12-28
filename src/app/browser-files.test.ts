import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * A page that runs in the browser must not reach server-only code, even through a chain of imports.
 * Typecheck and the other tests pass when it does; only the production build fails.
 */
const SERVER_ONLY = new Set([
  ...builtinModules, 'server-only', 'next/headers', 'web-push', 'nodemailer', 'ioredis', 'pg',
  '@aws-sdk/client-s3', 'livekit-server-sdk',
]);
const SRC = path.resolve('src');
type FileInfo = { directives: string[]; imports: string[] };
const known = new Map<string, FileInfo>();

function read(file: string): FileInfo {
  const saved = known.get(file);
  if (saved) return saved;
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
  const info: FileInfo = { directives: [], imports: [] };
  for (const node of source.statements) {
    if (!ts.isExpressionStatement(node) || !ts.isStringLiteral(node.expression)) break;
    info.directives.push(node.expression.text);
  }
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const onlyTypes = clause && (clause.isTypeOnly
        || (!clause.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)));
      if (!onlyTypes) info.imports.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      info.imports.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      info.imports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  known.set(file, info);
  return info;
}

function find(from: string, name: string): string | null {
  const base = name.startsWith('@/') ? path.join(SRC, name.slice(2)) : name.startsWith('.') ? path.join(path.dirname(from), name) : null;
  if (!base) return null;
  return ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => path.normalize(base + end))
    .find((file) => /\.tsx?$/.test(file) && fs.existsSync(file)) ?? null;
}

function serverCodeInBrowser(): { problems: string[]; browserFiles: number } {
  const problems: string[] = [];
  const seen = new Set<string>();
  let browserFiles = 0;
  // Components are checked on their own too, so one that no page uses yet is still safe to use.
  const queue = ['app', 'components'].flatMap((folder) => (fs.readdirSync(path.join(SRC, folder), { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|(^|[\\/])route\.ts$/.test(file))
    .map((file) => ({ file: path.join(SRC, folder, file), browser: false, trail: [] as string[] })));
  while (queue.length) {
    const { file, browser: fromBrowser, trail } = queue.shift()!;
    const { directives, imports } = read(file);
    if (directives.includes('use server')) continue;
    const browser = fromBrowser || directives.includes('use client');
    if (seen.has(`${browser}|${file}`)) continue;
    seen.add(`${browser}|${file}`);
    if (browser) browserFiles += 1;
    const here = [...trail, path.relative(SRC, file)];
    for (const name of imports) {
      if (browser && (name.startsWith('node:') || SERVER_ONLY.has(name))) problems.push([...here, name].join(' -> '));
      const next = find(file, name);
      if (next) queue.push({ file: next, browser, trail: here });
    }
  }
  return { problems, browserFiles };
}

describe('files that run in the browser', () => {
  it('never reach server-only code', () => {
    const { problems, browserFiles } = serverCodeInBrowser();
    expect(browserFiles).toBeGreaterThan(300);
    expect(problems).toEqual([]);
  }, 60_000);
});
