import { share } from './share';

describe('share', () => {
  it('says a part of a whole in 100', () => {
    expect(share(0, 8)).toBe(0);
    expect(share(2, 8)).toBe(25);
    expect(share(8, 8)).toBe(100);
  });
});
