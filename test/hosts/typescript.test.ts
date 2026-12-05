import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeHostText, resolveDenotation } from '../../src/denotation';
import {
  findJavaScriptLiterals,
  javascriptGrammarForLanguageId,
  javascriptHost,
} from '../../src/hosts/javascript';
import { typescriptGrammarForLanguageId, typescriptHost } from '../../src/hosts/typescript';
import { HostLiteral } from '../../src/hosts/types';
import { TreeSitterRuntime } from '../../src/treesitter';

function literals(text: string): HostLiteral[] {
  return typescriptHost.findLiterals(text);
}

function only(text: string): HostLiteral {
  const found = literals(text);
  assert.equal(found.length, 1, `expected one literal in ${JSON.stringify(text)}: ${JSON.stringify(found)}`);
  return found[0];
}

function denote(text: string, literal: HostLiteral = only(text)) {
  return resolveDenotation({ text, literal, host: typescriptHost });
}

function offlineRuntime(): TreeSitterRuntime {
  return {
    ready: false,
    error: 'not used',
    root: '.',
    failed: new Set<string>(),
    loadGrammar: async () => undefined,
    grammar: () => undefined,
    parse: () => undefined,
    compileQuery: () => undefined,
    runQuery: () => [],
  };
}

async function analyze(text: string) {
  return analyzeHostText(text, {
    host: typescriptHost,
    enabledSyntaxes: [],
    inferFromCallSites: true,
    maxLiteralLength: 200000,
    runtime: offlineRuntime(),
  });
}

function covered(text: string, spans: readonly { start: number; end: number }[]): string[] {
  return spans.map((span) => text.slice(span.start, span.end));
}

// --- Parser choice and metadata -------------------------------------------

test('the typescript host is shipped for .ts and .tsx', () => {
  assert.equal(typescriptHost.shipped, true);
  assert.deepEqual(typescriptHost.languageIds, ['typescript', 'typescriptreact']);
  assert.equal(typescriptHost.grammarId, 'typescript');
  assert.equal(typescriptHost.findLiterals, findJavaScriptLiterals);
  assert.deepEqual(typescriptHost.templateTags, ['sql', 'gql', 'graphql', 'css', 'html', 'xml']);
});

test('the parser choice uses tsx for typescriptreact and typescript for .ts', () => {
  assert.equal(typescriptGrammarForLanguageId('typescript'), 'typescript');
  assert.equal(typescriptGrammarForLanguageId('typescriptreact'), 'tsx');
  assert.equal(typescriptGrammarForLanguageId('TypeScriptReact'), 'tsx');
  assert.equal(javascriptGrammarForLanguageId('javascript'), 'javascript');
  assert.equal(javascriptGrammarForLanguageId('javascriptreact'), 'javascript');
});

test('the two hosts share the literal finder and the call-site table', () => {
  assert.equal(typescriptHost.findLiterals, javascriptHost.findLiterals);
  assert.deepEqual(typescriptHost.callSites, javascriptHost.callSites);
});

// --- TypeScript syntax ----------------------------------------------------

test('type annotations and generics do not hide a tagged template', () => {
  const text = [
    'interface Row { id: number }',
    'const q: string = sql`SELECT id FROM rows`;',
  ].join('\n');
  const literal = only(text);
  assert.equal(literal.tag, 'sql');
  assert.equal(denote(text)?.target, 'sql');
});

test('a generic call site still reports its callee', () => {
  const text = 'const rows = db.query<Row>("SELECT id FROM rows");';
  const literal = only(text);
  assert.equal(literal.callee, 'query');
  assert.equal(literal.argument, 0);
  assert.equal(denote(text)?.reason, 'call-site');
});

test('a generic call site with an object type argument still reports its callee', () => {
  const text = 'const rows = db.query<{ id: number }>("SELECT id FROM rows");';
  assert.equal(only(text).callee, 'query');
});

test('a type-annotated negative case is still gated', () => {
  assert.equal(denote('const rows = db.query<Row>("hello");'), undefined);
});

test('enum and decorator strings are literals but not candidates', async () => {
  const text = [
    '@Component({ selector: "app-root" })',
    'export class Repository<T extends { id: number }> {',
    '  enum Mode { Read = "read", Write = "write" }',
    '  find(): Promise<T[]> {',
    '    return this.db.query<T>("SELECT * FROM items");',
    '  }',
    '}',
  ].join('\n');
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  assert.equal(analysis.literals[0].reason, 'call-site');
  assert.equal(analysis.literals[0].syntax, 'sql');
});

test('a literal at argument 1 is not a call site in a generic call', () => {
  const text = 'db.query<Row>("first", "SELECT 1");';
  const found = literals(text);
  assert.equal(found.length, 2);
  assert.equal(found[1].callee, undefined);
  assert.equal(denote(text, found[1]), undefined);
});

// --- TSX ------------------------------------------------------------------

test('a TSX file with JSX finds the tagged template and nothing else as a candidate', async () => {
  const text = [
    "import { sql } from './db';",
    '',
    'export function UserList({ ids }: { ids: string[] }) {',
    '  const query = sql`SELECT id, name FROM users WHERE id IN (${ids.join(\', \')})`;',
    '  return <ul className="users">{ids.map((id) => <li key={id}>{id}</li>)}</ul>;',
    '}',
  ].join('\n');
  const analysis = await analyze(text);
  assert.equal(analysis.candidateCount, 1);
  const result = analysis.literals[0];
  assert.equal(result.reason, 'tagged-template');
  assert.equal(result.syntax, 'sql');
  assert.ok(covered(text, result.spans).includes('SELECT'));
  assert.ok(covered(text, result.spans).includes('FROM'));
});

test('a JSX attribute string is not a candidate', async () => {
  const analysis = await analyze('const el = <div className="users">users</div>;');
  assert.equal(analysis.candidateCount, 0);
});

// --- Denotations shared with JavaScript -----------------------------------

test('the typescript host accepts the same tags and comment variant', () => {
  assert.equal(denote('const q = gql`{ users { id } }`;')?.target, 'gql');
  assert.equal(denote('const q = /*sql*/`SELECT 1`;')?.target, 'sql');
  assert.equal(denote('const q = /* language=sql */ `SELECT 1`;')?.reason, 'comment-directive');
});

test('a negative case per denotation rule holds for typescript', () => {
  assert.equal(denote('const q = htmlx`SELECT 1`;'), undefined);
  assert.equal(denote('const q = String.raw`SELECT 1`;'), undefined);
  assert.equal(denote('const q = /*sql*/ "SELECT 1";'), undefined);
  assert.equal(denote('const q = db.createQuery("SELECT 1");'), undefined);
  assert.equal(denote('await db.execute(`SELECT * FROM ${table}`);'), undefined);
});

test('a tagged sql template in tsx names sql, so its hint is hidden', async () => {
  const text = 'const q = sql`\nSELECT id\nFROM users\n`;';
  const result = (await analyze(text)).literals[0];
  assert.equal(result.hintOffset, undefined);
});
