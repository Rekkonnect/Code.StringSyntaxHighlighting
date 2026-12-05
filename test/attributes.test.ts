import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStringSyntaxAttributes, syntaxAttributesNearDefinition } from '../src/attributes';

test('reads a StringSyntax attribute above a property', () => {
  const code = `using System.Diagnostics.CodeAnalysis;

public sealed record Quiz
{
    [StringSyntax("markdown")]
    public required string Instructions { get; init; }

    [JsonPropertyName("plain")]
    public string Plain { get; init; }
}
`;
  const hits = syntaxAttributesNearDefinition(code, code.indexOf('Instructions'));
  assert.deepEqual(hits.map((hit) => hit.syntax), ['markdown']);
});

test('does not leak an attribute from the previous member', () => {
  const code = `class C
{
    [StringSyntax("markdown")]
    public string A;

    public string B;
}
`;
  assert.deepEqual(syntaxAttributesNearDefinition(code, code.lastIndexOf('B')), []);
});

test('reads multiple attributes and a same-line attribute', () => {
  const code = `class C
{
    [JsonPropertyName("b"), StringSyntax("json")]
    public string B { get; init; }

    [StringSyntax("markdown")] public string C { get; init; }
}
`;
  assert.deepEqual(
    syntaxAttributesNearDefinition(code, code.indexOf('B {')).map((hit) => hit.syntax),
    ['json'],
  );
  assert.deepEqual(
    syntaxAttributesNearDefinition(code, code.indexOf('C {')).map((hit) => hit.syntax),
    ['markdown'],
  );
});

test('reads a multiline attribute and fully qualified names', () => {
  const code = `class C
{
    [System.Diagnostics.CodeAnalysis.StringSyntax(
        "markdown")]
    public string A { get; init; }
}
`;
  assert.deepEqual(syntaxAttributesNearDefinition(code, code.indexOf('A {')).map((hit) => hit.syntax), ['markdown']);
});

test('supports named arguments and ignores comments', () => {
  const code = `class C
{
    /// Example: [StringSyntax("json")]
    [StringSyntax(syntax: "markdown")]
    public string A { get; init; }
}
`;
  assert.deepEqual(syntaxAttributesNearDefinition(code, code.indexOf('A {')).map((hit) => hit.syntax), ['markdown']);
});

test('ignores lookalike attribute names', () => {
  const hits = parseStringSyntaxAttributes('[MyStringSyntax("markdown")]');
  assert.deepEqual(hits, []);
});

test('parses escaped and unicode syntax names', () => {
  const hits = parseStringSyntaxAttributes('[StringSyntax("mark\\u0064own")]');
  assert.deepEqual(hits.map((hit) => hit.syntax), ['markdown']);
});
