import { inputBinding, outputBinding, signal } from '@angular/core';
import { render, screen } from '@testing-library/angular/zoneless';
import userEvent from '@testing-library/user-event';

import { LessonLine } from './lesson-line';

/** The line as a page holds it: given a sentence a test changes, with what its two buttons asked for counted. */
async function renderLine(first: string | null) {
  const line = signal(first);
  const asked = { putAway: 0, tipsOff: 0 };
  const { fixture } = await render(LessonLine, {
    bindings: [inputBinding('line', line), outputBinding('putAway', () => asked.putAway++), outputBinding('tipsOff', () => asked.tipsOff++)],
  });
  return { line, asked, user: userEvent.setup(), settle: () => fixture.whenStable() };
}

describe('LessonLine (Issue-452)', () => {
  it('keeps its live region in the page, empty, and offers nothing while no lesson prompts', async () => {
    await renderLine(null);
    expect(screen.getByRole('status', { name: 'Tip' })).toBeEmptyDOMElement();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says the sentence in the region that was there before it, with its two buttons beside the region and not in it', async () => {
    const { line, settle } = await renderLine(null);
    const region = screen.getByRole('status');
    line.set('You can build the mine now.');
    await settle();
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent(/^You can build the mine now\.$/);
    expect(screen.getByRole('group', { name: 'This tip' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Put away' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn off tips' })).toBeInTheDocument();
  });

  it('asks for the lesson to be put away and for the tips to be turned off, and does neither itself', async () => {
    const { asked, user } = await renderLine('Send a hero on a job.');
    await user.click(screen.getByRole('button', { name: 'Put away' }));
    expect(asked).toEqual({ putAway: 1, tipsOff: 0 });
    await user.click(screen.getByRole('button', { name: 'Turn off tips' }));
    expect(asked).toEqual({ putAway: 1, tipsOff: 1 });
    expect(screen.getByRole('status')).toHaveTextContent(/^Send a hero on a job\.$/);
  });
});
