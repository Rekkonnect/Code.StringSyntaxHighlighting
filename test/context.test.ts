import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findTarget, langCommentSyntax } from '../src/context';
import { lexCSharp } from '../src/csharp';

function firstTarget(code: string, index = 0) {
  const { tokens, strings } = lexCSharp(code);
  assert.ok(strings[index], `expected a string at index ${index}`);
  return findTarget(code, tokens, strings[index], { honorLangComments: true });
}

test('assignment to a property in an object initializer', () => {
  const target = firstTarget('new Quiz { Instructions = """# Hi""" }');
  assert.equal(target?.kind, 'assignment');
  assert.equal(target?.name, 'Instructions');
});

test('assignment through this and a field declaration', () => {
  assert.equal(firstTarget('this.Instructions = "x";')?.name, 'Instructions');
  assert.equal(firstTarget('private string Instructions = "x";')?.name, 'Instructions');
  assert.equal(firstTarget('string body = "x";')?.name, 'body');
});

test('named argument', () => {
  const target = firstTarget('Render(markdown: """# Hi""");');
  assert.equal(target?.kind, 'namedArgument');
  assert.equal(target?.name, 'markdown');
});

test('positional arguments and collection elements are not targets', () => {
  assert.equal(firstTarget('Render("""# Hi""");'), null);
  assert.equal(firstTarget('var all = new[] { """a""", """b""" };'), null);
  assert.equal(firstTarget('var all = new List<string> { """a""" };'), null);
});

test('concatenation and null coalescing are not direct assignments', () => {
  assert.equal(firstTarget('Foo = """a""" + """b""";'), null);
  assert.equal(firstTarget('Foo = """a""" ?? """b""";'), null);
});

test('ternary branches are not named arguments', () => {
  assert.equal(firstTarget('Render(flag ? """a""" : """b""");'), null);
  assert.equal(firstTarget('Render(flag ? "a" : """b""");'), null);
});

test('property patterns are not assignments', () => {
  assert.equal(firstTarget('if (x is Quiz { Instructions: """# Hi""" }) { }'), null);
});

test('attribute arguments are not targets', () => {
  assert.equal(firstTarget('[StringSyntax("markdown")] public string A;'), null);
  assert.equal(firstTarget('[StringSyntax(syntax: "markdown")] public string A;'), null);
});

test('lang comments are recognized immediately before the literal', () => {
  assert.equal(firstTarget('/*lang=markdown*/ """# Hi"""')?.kind, 'langComment');
  assert.equal(firstTarget('/*lang=markdown*/ """# Hi"""')?.syntax, 'markdown');
  const code = 'var x = /* language=json */ """{}""";';
  assert.equal(langCommentSyntax(code, code.indexOf('"""')), 'json');
  assert.equal(firstTarget('/* lang=json */ """{}"""')?.syntax, 'json');
  assert.equal(firstTarget('/* lang=json */ Foo = """x"""')?.name, 'Foo');
});

test('a lang comment can win over an assignment target', () => {
  const target = firstTarget('Instructions = /*lang=markdown*/ """# Hi""";');
  assert.equal(target?.kind, 'langComment');
});

test('verbatim identifiers are normalized', () => {
  assert.equal(firstTarget('@class = """x""";')?.name, 'class');
});

test('initializer hints distinguish container types', () => {
  const code = 'var a = new Quiz { Instructions = """x""" }; var b = new QuizQuestion { Text = """y""" };';
  const { tokens, strings } = lexCSharp(code);
  assert.equal(findTarget(code, tokens, strings[0], { honorLangComments: true })?.containerHint, 'init:Quiz');
  assert.equal(findTarget(code, tokens, strings[1], { honorLangComments: true })?.containerHint, 'init:QuizQuestion');
});

test('with expressions and nested initializers have hints', () => {
  const withCode = 'quiz with { Instructions = """x""" }';
  const withLex = lexCSharp(withCode);
  assert.equal(
    findTarget(withCode, withLex.tokens, withLex.strings[0], { honorLangComments: true })?.containerHint,
    'with:quiz',
  );

  const nestedCode = 'new Outer { Inner = new Inner { Value = """x""" } }';
  const nestedLex = lexCSharp(nestedCode);
  assert.equal(
    findTarget(nestedCode, nestedLex.tokens, nestedLex.strings[0], { honorLangComments: true })?.containerHint,
    'init:Inner',
  );
});

test('method-body assignments do not pretend to be initializers', () => {
  const code = 'void M() { Instructions = """x"""; }';
  const { tokens, strings } = lexCSharp(code);
  assert.equal(
    findTarget(code, tokens, strings[0], { honorLangComments: true })?.containerHint,
    undefined,
  );
});

test('method-body assignments use the enclosing type hint', () => {
  const code = 'class A { void M() { Foo = """x"""; } } class B { void N() { Foo = """y"""; } }';
  const { tokens, strings } = lexCSharp(code);
  assert.equal(findTarget(code, tokens, strings[0], { honorLangComments: true })?.containerHint, 'type:A');
  assert.equal(findTarget(code, tokens, strings[1], { honorLangComments: true })?.containerHint, 'type:B');
});

test('nested types do not leak into the enclosing-type hint', () => {
  const code = 'class Outer { class Inner { } void M() { Foo = """x"""; } }';
  const { tokens, strings } = lexCSharp(code);
  assert.equal(findTarget(code, tokens, strings[0], { honorLangComments: true })?.containerHint, 'type:Outer');
});
