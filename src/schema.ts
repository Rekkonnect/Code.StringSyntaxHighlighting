import { findColorizer } from './syntaxes';

/**
 * Reads the embedded-language denotations of JSON Schemas.
 *
 * A string schema names the language of its value in one of two explicit ways:
 *   - `contentMediaType`, using a standard media type such as `text/markdown`;
 *   - `format`, naming a supported syntax id such as `markdown`.
 * Nothing else counts. A string is never guessed at from its property name.
 */

/** Standard media types and the supported syntax each one denotes. */
const mediaTypeSyntax = new Map<string, string>([
  ['text/markdown', 'markdown'],
  ['text/x-markdown', 'markdown'],
  ['application/yaml', 'yaml'],
  ['application/x-yaml', 'yaml'],
  ['text/yaml', 'yaml'],
  ['text/x-yaml', 'yaml'],
  ['application/toml', 'toml'],
  ['text/toml', 'toml'],
  ['application/xml', 'xml'],
  ['text/xml', 'xml'],
  ['application/xhtml+xml', 'xml'],
  ['text/html', 'xml'],
  ['application/sql', 'sql'],
  ['text/sql', 'sql'],
  ['text/x-sql', 'sql'],
  ['application/graphql', 'graphql'],
  ['text/x-graphql', 'graphql'],
  ['application/x-latex', 'latex'],
  ['application/x-tex', 'latex'],
  ['text/x-latex', 'latex'],
  ['text/x-tex', 'latex'],
]);

const compositions = ['allOf', 'anyOf', 'oneOf'] as const;

/** Path segment that stands for every item of an array. */
export const arrayItemSegment = '[]';

type JsonRecord = Record<string, unknown>;

/**
 * Supported syntax ids that the schemas explicitly denote for the value at
 * `path`. Path segments are property names, or `[]` for every array item.
 * Callers treat more than one id as ambiguous and leave the value alone.
 */
export function denotedSyntaxes(roots: readonly unknown[], path: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (const root of roots) {
    if (isRecord(root)) {
      new SchemaWalk(root, found).visit(root, path);
    }
  }
  return found;
}

class SchemaWalk {
  /** Node/path pairs already walked; keeps recursive schemas finite. */
  private readonly visited = new Map<object, Set<string>>();

  constructor(
    private readonly root: JsonRecord,
    private readonly found: Set<string>,
  ) {}

  visit(node: unknown, path: readonly string[]): void {
    if (!isRecord(node)) {
      return;
    }

    const key = path.join('\u0000');
    let seen = this.visited.get(node);
    if (!seen) {
      seen = new Set<string>();
      this.visited.set(node, seen);
    }
    if (seen.has(key)) {
      return;
    }
    seen.add(key);

    if (path.length === 0) {
      this.addDenotation(node);
    } else {
      this.descend(node, path);
    }

    for (const name of compositions) {
      const branches = node[name];
      if (Array.isArray(branches)) {
        for (const branch of branches) {
          this.visit(branch, path);
        }
      }
    }

    if (typeof node.$ref === 'string') {
      this.visit(this.resolve(node.$ref), path);
    }
  }

  private descend(node: JsonRecord, path: readonly string[]): void {
    const [segment, ...rest] = path;

    if (segment === arrayItemSegment) {
      // Tuple-form `items` arrays are not followed: an index is not a path here.
      this.visit(node.items, rest);
      return;
    }

    let matched = false;
    const properties = node.properties;
    if (isRecord(properties) && hasOwn(properties, segment)) {
      matched = true;
      this.visit(properties[segment], rest);
    }

    const patterns = node.patternProperties;
    if (isRecord(patterns)) {
      for (const [pattern, schema] of Object.entries(patterns)) {
        if (matchesPattern(pattern, segment)) {
          matched = true;
          this.visit(schema, rest);
        }
      }
    }

    if (!matched) {
      this.visit(node.additionalProperties, rest);
    }
  }

  private addDenotation(node: JsonRecord): void {
    if (typeof node.contentMediaType === 'string') {
      const syntax = mediaTypeSyntax.get(normalizeMediaType(node.contentMediaType));
      if (syntax) {
        this.found.add(syntax);
      }
    }

    if (typeof node.format === 'string') {
      const colorizer = findColorizer(node.format);
      if (colorizer) {
        this.found.add(colorizer.id);
      }
    }
  }

  /** Resolves a local `#/...` JSON pointer; external references are not followed. */
  private resolve(ref: string): unknown {
    if (!ref.startsWith('#')) {
      return undefined;
    }

    const pointer = ref.slice(1);
    if (pointer === '') {
      return this.root;
    }
    if (!pointer.startsWith('/')) {
      return undefined;
    }

    let current: unknown = this.root;
    for (const raw of pointer.slice(1).split('/')) {
      let part: string;
      try {
        part = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
      } catch {
        return undefined;
      }
      if (typeof current !== 'object' || current === null || !hasOwn(current, part)) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }
}

function normalizeMediaType(value: string): string {
  return value.split(';')[0].trim().toLowerCase();
}

function matchesPattern(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return false;
  }
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
