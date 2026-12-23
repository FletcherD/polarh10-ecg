/** Unix time in seconds. Never jumps when the phone's clock is adjusted. */
export const now = () => (performance.timeOrigin + performance.now()) / 1000;
