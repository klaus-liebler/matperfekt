// Syntax-Einfärbung im Bericht, in der Live-Ansicht und im Lernpfad: Token (wie monaco.editor.tokenize) → Spans mit Inline-Farbe
import { describe, expect, it } from 'vitest';
import { highlightTokens, CODE_COLORS } from '../src/editor/highlight';
import { cellsHtml, liveCells } from '../src/script/live';
import { report } from '../src/script/publish';
import { markdown } from '../src/learn/markdown';

// Token einer Zeile wie Monacos C#-Tokenizer sie liefert
const code = 'var n = 5; // Punkte\nPrint("a<b");';
const tokens = [
  [{ offset: 0, type: 'keyword.cs' }, { offset: 3, type: '' }, { offset: 4, type: 'identifier.cs' }, { offset: 5, type: '' }, { offset: 6, type: 'delimiter.cs' },
   { offset: 7, type: '' }, { offset: 8, type: 'number.cs' }, { offset: 9, type: 'delimiter.cs' }, { offset: 10, type: '' }, { offset: 11, type: 'comment.cs' }],
  [{ offset: 0, type: 'identifier.cs' }, { offset: 5, type: 'delimiter.parenthesis.cs' }, { offset: 6, type: 'string.quote.cs' }, { offset: 7, type: 'string.cs' },
   { offset: 10, type: 'string.quote.cs' }, { offset: 11, type: 'delimiter.parenthesis.cs' }],
];

describe('Code-Einfärbung', () => {
  it('färbt Schlüsselwort, Zahl, Kommentar und Text wie das helle Editor-Thema', () => {
    const h = highlightTokens(code, tokens);
    expect(h).toContain(`<span style="color:${CODE_COLORS.keyword}">var</span>`);
    expect(h).toContain(`<span style="color:${CODE_COLORS.number}">5</span>`);
    expect(h).toContain(`<span style="color:${CODE_COLORS.comment}">// Punkte</span>`);
    expect(h).toContain(`<span style="color:${CODE_COLORS.string}">&#34;a&#60;b&#34;</span>`); // Anführungszeichen und Inhalt in einem Span
  });

  it('verliert keinen Text: ohne Tags steht der maskierte Quelltext da', () => {
    const h = highlightTokens(code, tokens).replace(/<\/?span[^>]*>/g, '');
    expect(h).toBe('var n = 5; // Punkte\nPrint(&#34;a&#60;b&#34;);');
  });

  it('Bericht nimmt den eingefärbten Code, bleibt eigenständig', () => {
    const cells = liveCells(code);
    const page = report({ title: 'T', cells, date: 'heute', fig: () => '', code: src => highlightTokens(src, tokens) });
    expect(page).toContain('<pre class="code"><span style="color:#0000ff">var</span>');
    expect(page).not.toMatch(/<link|<script|(src|href)=["']?https?:/i);
    // ohne Einfärber bleibt es reiner, maskierter Text
    expect(cellsHtml(cells, () => '')).toContain('<pre class="code">var n = 5; // Punkte');
  });

  it('Lernpfad: Codeblöcke ```cs über den Einfärber, andere Sprachen nur maskiert', () => {
    const color = (src: string, lang: string) => (lang === 'cs' ? `<i>${src}</i>` : undefined);
    expect(markdown('```cs\nvar x = 1;\n```', color)).toBe('<pre><code class="lang-cs"><i>var x = 1;</i></code></pre>');
    expect(markdown('```text\na<b\n```', color)).toBe('<pre><code class="lang-text">a&#60;b</code></pre>');
  });
});
