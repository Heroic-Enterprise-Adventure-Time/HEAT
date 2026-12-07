import { listWords } from './list-words';

describe('listWords', () => {
  it('joins the last with and, the rest with commas, and says one as it is', () => {
    expect(listWords([])).toBe('');
    expect(listWords(['a'])).toBe('a');
    expect(listWords(['a', 'b'])).toBe('a and b');
    expect(listWords(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
