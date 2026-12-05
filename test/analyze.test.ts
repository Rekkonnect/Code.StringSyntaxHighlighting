import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeText, TargetResolver } from '../src/analyze';
import { styleAt } from '../src/style';

const options = (resolve: TargetResolver, overrides: Partial<Parameters<typeof analyzeText>[1]> = {}) => ({
  enabledSyntaxes: ['markdown'],
  honorLangComments: true,
  interpolatedStrings: true,
  maxLiteralLength: 200000,
  resolve,
  ...overrides,
});

const markdownResolver: TargetResolver = async (target) => {
  if (target.name === 'Instructions' || target.name === 'markdown' || target.name === 'Foo') {
    return {
      syntaxes: [{ syntax: 'markdown', evidence: '[StringSyntax("markdown")]' }],
      definition: 'Quiz.cs:15',
    };
  }
  return { syntaxes: [], definition: 'Other.cs:1' };
};

const sample = String.raw`class C
{
    public string Instructions { get; init; } = "";
    public string Plain { get; init; } = "";
}

class Use
{
    void M()
    {
        var value = new C
        {
            Instructions = """
                # Hello

                **bold** and [link](https://example.com)
                """,
            Plain = "not markdown",
        };
    }
}
`;

test('highlights markdown assigned to an annotated property, not to a plain one', async () => {
  const analysis = await analyzeText(sample, options(markdownResolver));
  assert.equal(analysis.literals.length, 2);
  assert.deepEqual(analysis.unresolved, []);

  const instructions = analysis.literals.find((item) => item.target.name === 'Instructions');
  assert.ok(instructions);
  assert.equal(instructions.reason, 'attribute');
  assert.equal(instructions.definition, 'Quiz.cs:15');
  assert.ok(instructions.spans.length > 0);

  const headingOffset = sample.indexOf('# Hello') + 2;
  assert.equal(styleAt(instructions.spans, headingOffset)?.color, 'keyword');

  const boldOffset = sample.indexOf('**bold**');
  assert.equal(styleAt(instructions.spans, boldOffset + 2)?.bold, true);

  const linkOffset = sample.indexOf('[link]');
  assert.equal(styleAt(instructions.spans, linkOffset + 1)?.color, 'link');

  const plain = analysis.literals.find((item) => item.target.name === 'Plain');
  assert.ok(plain);
  assert.equal(plain.reason, 'no-syntax-attribute');
  assert.equal(plain.spans.length, 0);
});

test('resolves each distinct target name once', async () => {
  const code = `Foo = """a""";\nBar = """b""";\nFoo = """c""";`;
  const calls: string[] = [];
  const resolve: TargetResolver = async (target) => {
    calls.push(target.name ?? '');
    return { syntaxes: [{ syntax: 'markdown', evidence: '' }] };
  };

  const analysis = await analyzeText(code, options(resolve));
  assert.deepEqual(calls.sort(), ['Bar', 'Foo']);
  assert.equal(analysis.literals.length, 3);
});

test('lang comments work without the language server', async () => {
  let calls = 0;
  const resolve: TargetResolver = async () => {
    calls++;
    return { syntaxes: [], error: 'no-definition' };
  };

  const code = 'var x = /*lang=markdown*/ """# Hi""";';
  const analysis = await analyzeText(code, options(resolve));
  assert.equal(calls, 0);
  assert.equal(analysis.literals[0].reason, 'lang-comment');
  assert.ok(analysis.literals[0].spans.length > 0);
});

test('lang comments can be disabled', async () => {
  const code = 'var x = /*lang=markdown*/ """# Hi""";';
  const analysis = await analyzeText(code, options(markdownResolver, { honorLangComments: false }));
  assert.equal(analysis.literals.length, 1);
  assert.equal(analysis.literals[0].reason, 'no-syntax-attribute');
  assert.equal(analysis.literals[0].target.name, 'x');
});

test('unresolved definitions are reported for retry', async () => {
  const resolve: TargetResolver = async () => ({ syntaxes: [], error: 'no-definition' });
  const analysis = await analyzeText('Foo = """# Hi""";', options(resolve));
  assert.deepEqual(analysis.unresolved, ['Foo']);
  assert.equal(analysis.literals[0].reason, 'no-definition');
});

test('interpolated strings can be skipped or highlighted with holes excluded', async () => {
  const code = 'Instructions = $"# Hi {name} there";';

  const skipped = await analyzeText(code, options(markdownResolver, { interpolatedStrings: false }));
  assert.equal(skipped.literals[0].reason, 'interpolated-disabled');
  assert.equal(skipped.literals[0].spans.length, 0);

  const highlighted = await analyzeText(code, options(markdownResolver));
  const spans = highlighted.literals[0].spans;
  assert.equal(styleAt(spans, code.indexOf('# Hi') + 2)?.color, 'keyword');
  assert.equal(styleAt(spans, code.indexOf('{name}')), undefined);
  assert.equal(styleAt(spans, code.indexOf('there'))?.color, 'keyword');
});

test('overlong literals are skipped', async () => {
  const analysis = await analyzeText('Foo = "0123456789";', options(markdownResolver, { maxLiteralLength: 5 }));
  assert.equal(analysis.literals[0].reason, 'too-long');
});

test('syntax names are matched case-insensitively', async () => {
  const resolve: TargetResolver = async () => ({ syntaxes: [{ syntax: 'Markdown', evidence: '' }] });
  const analysis = await analyzeText('Foo = """# Hi""";', options(resolve));
  assert.equal(analysis.literals[0].reason, 'attribute');
});

test('named arguments resolve the parameter', async () => {
  const analysis = await analyzeText('Render(markdown: """# Hi""");', options(markdownResolver));
  assert.equal(analysis.literals[0].target.kind, 'namedArgument');
  assert.equal(analysis.literals[0].reason, 'attribute');
});

test('positional arguments and concatenations are not candidates', async () => {
  for (const code of ['Render("""# Hi""");', 'Foo = """a""" + """b""";']) {
    const analysis = await analyzeText(code, options(markdownResolver));
    assert.equal(analysis.literals.length, 0, code);
    assert.equal(analysis.candidateCount, 0, code);
  }
});

test('raw string dedenting keeps heading offsets correct', async () => {
  const code = String.raw`Foo = """
    # Heading
    """;`;
  const analysis = await analyzeText(code, options(markdownResolver));
  const offset = code.indexOf('# Heading') + 2;
  assert.equal(styleAt(analysis.literals[0].spans, offset)?.color, 'keyword');
});


test('uses the colorizer selected by StringSyntax', async () => {
  const resolve: TargetResolver = async () => ({ syntaxes: [{ syntax: 'yaml', evidence: '' }] });
  const code = 'Foo = """key: value""";';
  const analysis = await analyzeText(code, options(resolve, { enabledSyntaxes: [] }));
  assert.equal(analysis.literals[0].colorizer, 'yaml');
  assert.equal(styleAt(analysis.literals[0].spans, code.indexOf('key'))?.color, 'key');
});

test('unsupported syntaxes are left alone', async () => {
  const resolve: TargetResolver = async () => ({ syntaxes: [{ syntax: 'cobol', evidence: '' }] });
  const analysis = await analyzeText('Foo = """x""";', options(resolve, { enabledSyntaxes: [] }));
  assert.equal(analysis.literals[0].reason, 'unsupported-syntax');
  assert.equal(analysis.literals[0].spans.length, 0);
});

test('enabledSyntaxes can disable a known syntax', async () => {
  const resolve: TargetResolver = async () => ({ syntaxes: [{ syntax: 'yaml', evidence: '' }] });
  const analysis = await analyzeText('Foo = """key: value""";', options(resolve, { enabledSyntaxes: ['markdown'] }));
  assert.equal(analysis.literals[0].reason, 'disabled-syntax');
  assert.equal(analysis.literals[0].spans.length, 0);
});
