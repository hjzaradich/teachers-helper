import { expect, it } from 'vitest';
import { find, marks, plain, prepare, type Doc } from './match';

const doc = (key: string, name: string, text: string): Doc => ({ key, name, text });
const marked = (snippet: string, query: string) => marks(snippet, query).map(({ start, end }) => snippet.slice(start, end));

it('finds a phrase before loose words, whatever the accents and quotes', () => {
  const docs = [doc('1', 'x.pdf', 'water moves by osmosis'), doc('2', 'y.pdf', 'The cell’s osmosis\n  moves water'), doc('3', 'Génétique.pdf', '')];
  expect(find(docs, 'osmosis moves water', 9).map((h) => h.key)).toEqual(['2', '1']);
  expect(find(docs, "cell's", 9)).toHaveLength(1);
  expect(find(docs, 'genetique', 9)).toEqual([{ key: '3', snippet: null }]);
  expect(find(docs, '  ', 9)).toEqual([]);
});

it.each([
  ['  The\u00a0CELL\r\n\t wall ', 'the cell wall'],
  ['Ge\u0301ne\u0301tique Génétique', 'genetique genetique'],
  ['“cell’s”', '"cell\'s"'],
  ['photo\u00adsynthesis', 'photosynthesis'],
  ['photo\u00ad\nsynthesis', 'photosynthesis'],
  ['photo-\n  synthesis', 'photosynthesis'],
  ['photo\u2010 \r\nsynthesis', 'photosynthesis'],
  ['Michaelis-\nMenten', 'michaelis-menten'],
  ['water -\nsalt', 'water - salt'],
  ['one-\n\ntwo', 'one- two'],
  ['pre\u2011lab cell–wall', 'pre-lab cell-wall'],
  ['ﬂuid diﬀusion CO₂', 'fluid diffusion co2'],
  ['a\u200bb', 'ab'],
  ['🧬 DNA', '🧬 dna'],
  ['HCO₃⁻ Ca²⁺', 'hco3- ca2+'],
  ['', ''],
])('makes %j plain', (text, expected) => {
  expect(plain(text)).toBe(expected);
  expect(plain(plain(text))).toBe(expected);
});

it('is the same for a long text as for its parts', () => {
  const part = 'The ﬂuid moves, génétique 🧬 photo-\nsynthesis. ';
  expect(plain(part.repeat(1000))).toBe(Array(1000).fill(plain(part)).join(' '));
});

it('puts the phrase in the name first, then in the text, then words apart, each in the order given', () => {
  const docs = [
    doc('apart', 'cell.pdf', 'the wall'),
    doc('text', 'a.pdf', 'A cell wall.'),
    doc('name', 'Cell wall.pdf', ''),
    doc('text 2', 'b.pdf', 'Cell wall again'),
    doc('half', 'cell.pdf', ''),
  ];
  expect(find(docs, 'cell wall', 9).map((h) => h.key)).toEqual(['name', 'text', 'text 2', 'apart']);
  expect(find(docs, 'cell wall', 2).map((h) => h.key)).toEqual(['name', 'text']);
  expect(find(docs, 'cell wall', 0)).toEqual([]);
});

it('matches inside a longer word', () => {
  expect(find([doc('1', 'a.txt', 'Photosynthesis')], 'synth', 9)).toEqual([{ key: '1', snippet: 'Photosynthesis' }]);
});

it('notices a new name or text on the same document', () => {
  const one = doc('1', 'old.txt', 'osmosis');
  prepare(one);
  one.name = 'new.txt';
  expect(find([one], 'old', 9)).toEqual([]);
  expect(find([one], 'new', 9)).toHaveLength(1);
  one.text = 'mitosis';
  expect(find([one], 'osmosis', 9)).toEqual([]);
  expect(find([one], 'mitosis', 9)).toHaveLength(1);
});

it('cuts a snippet of about 120 characters from the original, between words', () => {
  const text = `${'Before it all. '.repeat(40)}The  Génétique\nof  Peas ${'and after it. '.repeat(40)}`;
  const [{ snippet }] = find([doc('1', 'a', text)], 'genetique of peas', 9);
  expect(snippet).toMatch(/^…(all\. |it all\. |Before )?.*The Génétique of Peas and after it\..*…$/);
  expect(snippet!.length).toBeGreaterThan(90);
  expect(snippet!.length).toBeLessThan(125);
  expect(snippet).not.toMatch(/^…\S*(efore|fore)\b/);
});

// What comes before the match is shorter or longer in the plain text than in the original.
it.each([
  ['accents stored apart', 'e\u0301a\u0300 '],
  ['ligatures', 'ﬃ ﬁ ﬂ '],
  ['soft hyphens', 'a\u00adb\u00adc '],
  ['words split over lines', 'mem-\n   brane '],
  ['wide spaces', 'a  \n\n\t b '],
  ['emoji', '🧬🔬 '],
])('finds the right place after %s', (_, filler) => {
  const text = `${filler.repeat(300)}“The Kre\u0301bs cy\u00adcle” makes ﬁ-\nbers ${filler.repeat(300)}`;
  const [{ snippet }] = find([doc('1', 'a', text)], 'krebs cycle" makes fi', 9);
  expect(snippet).toContain('“The Kre\u0301bs cycle” makes ﬁbers');
  expect(marked(snippet!, 'krebs cycle')).toEqual(['Kre\u0301bs cycle']);
  expect(marked(snippet!, 'krebs cycle" makes fi')).toHaveLength(1);
});

it('has the match in every snippet, wherever it is', () => {
  const text = Array.from({ length: 400 }, (_, i) => `w${i}x ${i % 3 ? 'ﬁlm' : 'e\u0301lan-\nvital'}`).join(' \u00a0\n');
  const one = doc('1', 'a', text);
  for (let i = 0; i < 400; i++) expect(marked(find([one], `W${i}X`, 1)[0].snippet!, `W${i}X`)).toEqual([`w${i}x`]);
});

it('keeps whole characters when there is nowhere to cut', () => {
  const [{ snippet }] = find([doc('1', 'a', `${'🧬'.repeat(200)}gene${'🔬'.repeat(200)}`)], 'gene', 9);
  expect(snippet).toMatch(/^…🧬+gene🔬+…$/u);
});

it('shows the longest word when the words are apart, and nothing when only the name has them', () => {
  const text = `The start. ${'Filler here. '.repeat(40)}Mitochondria at the end.`;
  expect(find([doc('1', 'a', text)], 'the mitochondria', 9)[0].snippet).toContain('Mitochondria at the end.');
  expect(find([doc('1', 'Cell lab.pdf', 'Bring a lab coat.')], 'cell lab', 9)[0].snippet).toBeNull();
});

it('marks the phrase, or else its words', () => {
  expect(marked('The Cell wall and the cell.', 'cell wall')).toEqual(['Cell wall']);
  expect(marked('A wall, a Cell, a cell.', 'cell wall')).toEqual(['wall', 'Cell', 'cell']);
  expect(marked('osmosis', 'osmos smosis')).toEqual(['osmosis']);
  expect(marked('diﬀuse', 'dif')).toEqual(['diﬀ']);
  expect(marks('nothing', 'cell')).toEqual([]);
  expect(marks('nothing', ' ')).toEqual([]);
});

it('makes every character plain in one go', () => {
  const wrong: string[] = [];
  for (let code = 1; code < 0x20000; code++) {
    const once = plain(`a${String.fromCodePoint(code)}b`);
    if (plain(once) !== once) wrong.push(code.toString(16));
  }
  expect(wrong).toEqual([]);
});

// A long text is not gone through from its start, so the place to begin from must be right wherever it falls.
it('finds the right place everywhere in a long text', () => {
  const fillers = ['e\u0301lan ﬃ ', 'mem-\n   brane ', 'cy\u00ad\ncle', 'x   \n\n\t ', '🧬', 'Michaelis-\nMenten ', '\u200b⁻ '];
  let text = '  \n ';
  for (let i = 0; i < 9000; i++) text += `${fillers[i % 7]}${fillers[(i * i) % 7]} q${i}q `;
  const one = doc('1', 'a', text);
  expect(prepare(one).checkpoints.length).toBeGreaterThan(20);
  const whole = plain(text);
  for (let i = 0; i < 9000; i += 7) {
    const [{ snippet }] = find([one], `Q${i}Q`, 1);
    expect(marked(snippet!, `q${i}q`)).toEqual([`q${i}q`]);
    expect(whole).toContain(plain(snippet!.replaceAll('…', '')));
  }
});

it('does not slow down on a hyphen before many line breaks', () => {
  const start = performance.now();
  for (const space of ['\v', '\u2028', '\u2029', ' ', '\n']) plain(`a-${space.repeat(200_000)}!`);
  expect(performance.now() - start).toBeLessThan(2000);
});
