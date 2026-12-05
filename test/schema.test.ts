import assert from 'node:assert/strict';
import { test } from 'node:test';
import { denotedSyntaxes } from '../src/schema';

const schema = {
  type: 'object',
  properties: {
    notes: { type: 'string', contentMediaType: 'text/markdown' },
    plain: { type: 'string' },
    guessed: { type: 'string', description: 'markdown' },
    body: { type: 'string', format: 'markdown' },
    tagged: { type: 'string', contentMediaType: 'application/json' },
    versioned: { type: 'string', contentMediaType: 'Text/Markdown; charset=utf-8' },
    constructor: { type: 'string', contentMediaType: 'text/markdown' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { $ref: '#/definitions/markdownText' },
        },
      },
    },
    ambiguous: {
      oneOf: [
        { type: 'string', contentMediaType: 'text/markdown' },
        { type: 'string', contentMediaType: 'application/sql' },
      ],
    },
    composed: {
      allOf: [{ type: 'string' }, { type: 'string', contentMediaType: 'application/xml' }],
    },
    catalog: {
      type: 'object',
      additionalProperties: { type: 'string', format: 'yaml' },
    },
  },
  definitions: {
    markdownText: { type: 'string', contentMediaType: 'text/markdown' },
  },
};

test('contentMediaType denotes the embedded language of a property', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['notes'])], ['markdown']);
});

test('format naming a supported syntax denotes it too', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['body'])], ['markdown']);
});

test('media type parameters and letter case are ignored', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['versioned'])], ['markdown']);
});

test('a property name alone never denotes a language', () => {
  assert.equal(denotedSyntaxes([schema], ['plain']).size, 0);
  assert.equal(denotedSyntaxes([schema], ['guessed']).size, 0);
});

test('unsupported media types and unknown properties denote nothing', () => {
  assert.equal(denotedSyntaxes([schema], ['tagged']).size, 0);
  assert.equal(denotedSyntaxes([schema], ['missing']).size, 0);
});

test('prototype property names are not treated as schema keywords', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['constructor'])], ['markdown']);
  assert.equal(denotedSyntaxes([schema], ['toString']).size, 0);
});

test('array items are reached through the [] segment and local $ref', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['steps', '[]', 'text'])], ['markdown']);
  assert.equal(denotedSyntaxes([schema], ['steps', 'text']).size, 0);
});

test('additionalProperties applies to unlisted keys', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['catalog', 'anything'])], ['yaml']);
});

test('composition branches are collected; conflicting denotations are both reported', () => {
  assert.deepEqual([...denotedSyntaxes([schema], ['composed'])], ['xml']);
  assert.deepEqual([...denotedSyntaxes([schema], ['ambiguous'])].sort(), ['markdown', 'sql']);
});

test('recursive references terminate', () => {
  const recursive = {
    definitions: { node: { properties: { child: { $ref: '#/definitions/node' } } } },
    $ref: '#/definitions/node',
  };
  assert.equal(denotedSyntaxes([recursive], ['child', 'child', 'child']).size, 0);
});

test('an empty path reads the root schema itself', () => {
  assert.deepEqual([...denotedSyntaxes([{ contentMediaType: 'text/markdown' }], [])], ['markdown']);
});
