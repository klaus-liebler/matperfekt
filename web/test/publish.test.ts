import { describe, expect, it } from 'vitest';
import { isReport, report } from '../src/script/publish';

describe('Publish', () => {
  const html = report({ title: 'a<b', source: 'var x = 1 < 2;\n//%% Zweiter Teil\nPrint(x);', output: '1 & 2', figures: ['<figure></figure>'], date: 'heute' });
  it('macht aus Abschnitten Überschriften und maskiert Sonderzeichen', () => {
    expect(html).toContain('<h1>a&#60;b</h1>');
    expect(html).toContain('<pre class="code">var x = 1 &#60; 2;</pre>');
    expect(html).toContain('<h2>Zweiter Teil</h2>\n<pre class="code">Print(x);</pre>');
    expect(html).toContain('<pre>1 &#38; 2</pre>');
  });
  it('erkennt eigene Berichte', () => {
    expect(isReport(html)).toBe(true);
    expect(isReport('<html></html>')).toBe(false);
  });
});
