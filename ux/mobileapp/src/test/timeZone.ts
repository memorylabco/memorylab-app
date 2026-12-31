import { runInThisContext } from 'node:vm';

// Jest gives a test a copy of process.env, and Node changes its zone only through its own.
const { env } = runInThisContext('process') as NodeJS.Process;
const before = env.TZ;

export function setTimeZone(zone: string) {
  env.TZ = zone;
}

export function restoreTimeZone() {
  if (before === undefined) delete env.TZ;
  else env.TZ = before;
}
