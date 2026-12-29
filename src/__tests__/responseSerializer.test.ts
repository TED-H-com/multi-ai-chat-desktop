import { describe, expect, it } from 'vitest';
import { finalResponseText, serializeResponseText } from '../../injected/responseSerializer';

interface FakeNode {
  nodeType: number;
  tagName?: string;
  childNodes?: FakeNode[];
  attributes?: Record<string, string>;
  readonly textContent: string;
  getAttribute?: (name: string) => string | null;
}

function text(content: string): FakeNode {
  return { nodeType: 3, textContent: content };
}

function element(tag: string, children: FakeNode[] = [], attributes: Record<string, string> = {}): FakeNode {
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    childNodes: children,
    attributes,
    get textContent() {
      return children.map((child) => child.textContent).join('');
    },
    getAttribute(name) {
      return attributes[name] ?? null;
    },
  };
}

const serialize = (node: FakeNode) => serializeResponseText(node as unknown as Element);

describe('serializeResponseText', () => {
  it('keeps block boundaries and converts semantic inline markup', () => {
    const root = element('div', [
      element('h2', [text('Result')]),
      element('p', [text('First '), element('strong', [text('important')]), text(' line.')]),
      element('p', [text('Second'), element('br'), text('line with '), element('em', [text('emphasis')])]),
      element('a', [text('Source')], { href: 'https://example.com/docs' }),
    ]);

    expect(serialize(root)).toBe(
      '## Result\n\nFirst **important** line.\n\nSecond\nline with *emphasis*\n\n[Source](https://example.com/docs)',
    );
  });

  it('drops aria-hidden prose but keeps it in inline code and link labels', () => {
    const span = (value: string) => element('span', [text(value)], { 'aria-hidden': 'true' });
    const root = element('p', [
      span('decoration'), text('See '), element('code', [span('x')]), text(' in '),
      element('a', [span('Docs')], { href: 'https://example.org/' }),
    ]);

    expect(serialize(root)).toBe('See `x` in [Docs](https://example.org/)');
  });

  it('keeps ordered, unordered, and nested list structure', () => {
    const root = element('ul', [
      element('li', [text('one')]),
      element('li', [text('two'), element('ol', [element('li', [text('nested')])])]),
    ]);

    expect(serialize(root)).toBe('- one\n- two\n  1. nested');
  });

  it('preserves list starts and the order of prose around nested lists, skipping hidden entries', () => {
    const root = element('ol', [
      element('li', [text('preview')], { 'aria-hidden': 'true' }),
      element('li', [
        text('intro'),
        element('ul', [element('li', [text('nested')])]),
        element('ol', [element('li', [text('preview')])], { 'aria-hidden': 'true' }),
        text('conclusion'),
      ]),
      element('li', [text('next')]),
    ], { start: '9' });
    expect(serialize(root)).toBe('9. intro\n   - nested\n\n   conclusion\n10. next');
  });

  it('keeps the entire code fence in its blockquote and list', () => {
    const code = element('pre', [element('code', [text('one\n  two')])]);
    const list = element('ul', [element('li', [code])]);
    const fence = '```';
    expect(serialize(element('blockquote', [list]))).toBe(
      '> - ' + fence + '\n>   one\n>     two\n>   ' + fence,
    );
  });

  it('excludes hidden rows and sections without discarding visible table cells', () => {
    const row = element('tr', [element('td', [text('preview')])], { 'aria-hidden': 'true' });
    const table = element('table', [
      element('tbody', [element('tr', [element('td', [text('hidden')])])], { 'aria-hidden': 'true' }),
      element('tr', [element('th', [text('title')])]), row,
      element('tr', [element('td', [text('value')])]),
    ]);
    expect(serialize(table)).toBe('| title |\n| --- |\n| value |');
  });

  it('converts only direct table rows and cells, escaping pipes without duplicating nested rows', () => {
    const nested = element('table', [element('tbody', [element('tr', [element('td', [text('inner|value')])])])]);
    const root = element('table', [
      element('thead', [element('tr', [element('th', [text('Name')]), element('th', [text('Value')])])]),
      element('tbody', [element('tr', [element('td', [text('outer')]), element('td', [text('cell '), nested])])]),
    ]);

    const serialized = serialize(root);
    expect(serialized).toBe('| Name | Value |\n| --- | --- |\n| outer | cell inner\\|value |');
    expect(serialized.split('\n')).toHaveLength(3);
  });

  it('keeps aria-hidden cells under their headers and reads math inside aria-hidden wrappers', () => {
    const formula = element('math', [element('annotation', [text('x^2')], { encoding: 'application/x-tex' })]);
    const root = element('table', [
      element('tr', [element('th', [text('Name')]), element('th', [text('Value')])]),
      element('tr', [element('td', [text('A')], { 'aria-hidden': 'true' }), element('td', [text('B')])]),
      element('tr', [
        element('th', [text('C')], { 'aria-hidden': 'true' }),
        element('td', [element('span', [formula], { 'aria-hidden': 'true' })]),
      ]),
    ]);

    expect(serialize(root)).toBe('| Name | Value |\n| --- | --- |\n| A | B |\n| C | $x^2$ |');
  });

  it('skips hidden table rows, cells and inline previews without losing math', () => {
    const root = element('table', [
      element('tr', [element('td', [text('old row')])], { hidden: '' }),
      element('tr', [
        element('td', [text('old cell')], { hidden: '' }),
        element('td', [
          text('42'), element('span', [text('41')], { hidden: 'hidden' }),
          element('span', [text('40')], { hidden: '' }),
        ]),
        element('td', [element('span', [
          element('span', [text('x²')], { 'aria-hidden': 'true' }),
        ], { class: 'katex', 'aria-hidden': 'true' })]),
      ]),
    ]);
    expect(serializeResponseText(root as unknown as Element, '.hidden')).toBe('| 42 | x² |\n| --- | --- |');
  });

  it('converts tables whose rows are direct children of <table>', () => {
    const root = element('table', [
      element('tr', [element('th', [text('Name')]), element('th', [text('Value')])]),
      element('tr', [element('td', [text('a')]), element('td', [text('b')])]),
    ]);

    expect(serialize(root)).toBe('| Name | Value |\n| --- | --- |\n| a | b |');
  });

  it('uses fenced code while preserving indentation on the very first preformatted line', () => {
    const root = element('pre', [
      element('code', [text('    firstLine()\n  secondLine()')], { class: 'language-ts' }),
    ]);

    expect(serialize(root)).toBe('```ts\n    firstLine()\n  secondLine()\n```');
  });

  it('keeps a code block whose only text is in aria-hidden highlighter spans', () => {
    const code = Object.assign(element('code', [
      element('span', [text('if (ok)')], { 'aria-hidden': 'true' }),
      element('span', [text('  return 42')], { 'aria-hidden': 'true' }),
    ]), { innerText: 'if (ok)\n  return 42' });

    expect(serialize(element('pre', [code]))).toBe('```\nif (ok)\n  return 42\n```');
  });

  it.each([undefined, '[role="status"]'])('keeps hidden copies out of literal text with omissions %s', (selector) => {
    const preview = element('span', [text('old')], { hidden: '' });
    const duplicate = element('span', [text('duplicate')], { hidden: 'hidden' });
    const code = element('code', [text('  return '), preview, text('42'), duplicate]);
    const root = element('div', [
      element('p', [element('code', [preview, text('inline'), duplicate])]),
      element('pre', [element('code', [text('wrong')], { hidden: '' }), code]),
      element('pre', [Object.assign(element('code', [text('visible'), duplicate]), { innerText: 'visible\nduplicate' })]),
      element('p', [element('a', [text('Source'), duplicate, preview], { href: 'https://example.org/' })]),
      element('p', [text('hidden prose')], { hidden: '' }),
    ]);
    expect(serializeResponseText(root as unknown as Element, selector)).toBe([
      '`inline`', '```\n  return 42\n```', '```\nvisible\n```', '[Source](https://example.org/)',
    ].join('\n\n'));
  });

  it('fences bare <pre> blocks that have no inner <code>', () => {
    const root = element('pre', [text('if x:\n    y()')]);

    expect(serialize(root)).toBe('```\nif x:\n    y()\n```');
  });

  it('recovers code-block line breaks from the rendered layout when the markup has none', () => {
    // A highlighter that wraps every line in its own element leaves no newline character in the
    // markup. textContent then joins the lines into one run-on string that still carries their
    // indentation, which flattens an ASCII diagram into a single unreadable line in the export.
    const lines = ['PostgreSQL', '├── users', '└── memories'];
    const code = Object.assign(
      element('code', lines.map((line) => element('span', [text(line)]))),
      { innerText: lines.join('\n') },
    );

    expect(serialize(element('pre', [code]))).toBe('```\nPostgreSQL\n├── users\n└── memories\n```');
  });

  it('ignores incidental outer whitespace when checking line-wrapped code markup', () => {
    const lines = ['PostgreSQL', '├── users', '└── memories'];
    const code = Object.assign(
      element('code', [
        text('\n  '),
        ...lines.map((line) => element('span', [text(line)])),
        text('  \n'),
      ]),
      { innerText: lines.join('\n') },
    );

    expect(serialize(element('pre', [code]))).toBe('```\nPostgreSQL\n├── users\n└── memories\n```');
  });

  it('keeps the literal markup when the code block already carries its own newlines', () => {
    // innerText reports what the layout shows, which can drop leading indentation. Markup that
    // already has the line breaks is the more faithful source, so it wins.
    const code = Object.assign(element('code', [text('first()\n    second()')]), {
      innerText: 'first()\nsecond()',
    });

    expect(serialize(element('pre', [code]))).toBe('```\nfirst()\n    second()\n```');
  });

  it('restores code blocks verbatim when they contain String.replace substitution patterns', () => {
    // $&, $' and $` are special inside a replacement string and rewrite the block with the
    // placeholder or the surrounding text. The result still looks like valid code, and it is
    // forwarded verbatim to the next AI in the workflow.
    const code = 'echo "$&" && echo \'$`\' && echo "$\'" && echo "100$$"';
    const root = element('div', [
      element('p', [text('Run this:')]),
      element('pre', [element('code', [text(code)])]),
    ]);

    expect(serialize(root)).toBe(`Run this:\n\n\`\`\`\n${code}\n\`\`\``);
  });

  it('keeps rendered math instead of dropping the aria-hidden formula', () => {
    const katex = (tex: string, glyphs: string) =>
      element('span', [
        element('span', [
          element('math', [
            element('semantics', [
              element('mrow', [text(glyphs)]),
              element('annotation', [text(tex)], { encoding: 'application/x-tex' }),
            ]),
          ]),
        ], { class: 'katex-mathml' }),
        element('span', [text(glyphs)], { class: 'katex-html', 'aria-hidden': 'true' }),
      ], { class: 'katex', 'aria-hidden': 'true' });

    const root = element('p', [
      text('約 '),
      katex('\\$0.003', '$0.003'),
      text(' / 分鐘'),
    ]);
    const noSource = element('p', [
      text('約 '),
      element('span', [element('span', [text('$0.18')], { class: 'katex-html', 'aria-hidden': 'true' })], { class: 'katex' }),
      text(' / 小時'),
    ]);

    expect(serialize(root)).toBe('約 $\\$0.003$ / 分鐘');
    expect(serialize(noSource)).toBe('約 $0.18 / 小時');
  });

  it('serializes native block MathML as display TeX', () => {
    const formula = element('math', [
      element('semantics', [
        element('mrow', [text('x²')]),
        element('annotation', [text('x^2')], { encoding: 'application/x-tex' }),
      ]),
    ], { display: 'block' });
    const root = element('div', [text('Before'), formula, text('After')]);

    expect(serialize(root)).toBe('Before\n\n$$x^2$$\n\nAfter');
  });

  it('ignores non-elements safely and falls back when childNodes is unavailable', () => {
    const root = element('div', [
      { nodeType: 8, textContent: 'hidden comment' },
      element('span', [text('decorative')], { 'aria-hidden': 'true' }),
      element('span', [text('visible')]),
      element('button', [text('Copy')]),
    ]);
    const bare = { nodeType: 1, tagName: 'DIV', textContent: ' native answer ' };

    expect(serialize(root)).toBe('visible');
    expect(serializeResponseText(bare as unknown as Element)).toBe('native answer');
  });
});

describe('finalResponseText', () => {
  it('uses the finish-time DOM read as authoritative and falls back only when it is absent', () => {
    expect(finalResponseText('opening line', 'opening line and the rest')).toBe('opening line and the rest');
    expect(finalResponseText('a longer streamed draft', 'short final answer')).toBe('short final answer');
    expect(finalResponseText('same length A', 'same length B')).toBe('same length B');
    expect(finalResponseText('the cached answer', null)).toBe('the cached answer');
  });
});
