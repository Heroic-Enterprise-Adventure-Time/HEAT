import { render, screen, within } from '@testing-library/angular/zoneless';
import userEvent from '@testing-library/user-event';

import { Stepper } from './stepper';
import { stepsOf } from './steps';

/** A stepper of pine logs at the amount given, between the least and the most; answers what its steps set. */
async function stepperAt(amount: number, least: number, most: number): Promise<number[]> {
  const stepped: number[] = [];
  await render('<heat-stepper name="pine logs" [steps]="steps" (stepped)="stepped.push($event)">{{ amount }}</heat-stepper>', {
    imports: [Stepper],
    wrapperProperties: { amount, steps: stepsOf(amount, least, most), stepped },
  });
  return stepped;
}

const group = () => within(screen.getByRole('group', { name: 'pine logs' }));

describe('Stepper', () => {
  it('is a group named for what it counts, with the amount given as its status between the steps down and the steps up', async () => {
    await stepperAt(20, 0, 90);
    expect(group().getByRole('status')).toHaveTextContent(/^20$/);
    expect(group().getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      '−100 pine logs',
      '−10 pine logs',
      '−1 pine logs',
      '+1 pine logs',
      '+10 pine logs',
      '+100 pine logs',
    ]);
  });

  it('answers the amount a step lands on, and sets nothing from a step that would change nothing', async () => {
    const user = userEvent.setup();
    const stepped = await stepperAt(0, 0, 40);
    expect(group().getByRole('button', { name: '−1 pine logs' })).toBeDisabled();
    await user.click(group().getByRole('button', { name: '+10 pine logs' }));
    await user.click(group().getByRole('button', { name: '+100 pine logs' }));
    expect(stepped).toEqual([10, 40]);
  });
});
