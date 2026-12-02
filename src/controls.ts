export const CHARGE_TIME_MS = 1150;
export const KEYBOARD_AIM_STEP = .009;
export const POINTER_AIM_STEP = .00045;

export function cueSpeed(charge: number, opening: boolean): number {
  const minimum = .10;
  const maximum = opening ? 6 : 3.2;
  return minimum + (maximum - minimum) * charge ** 2;
}
