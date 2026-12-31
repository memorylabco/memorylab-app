import recorded from './globals.json';

type Described = { type: string; members?: string[]; prototype?: string[] };
export type Globals = Record<string, Described>;

// React Native's and Metro's own names, and what only a drawn screen adds.
const internal = /^(_|\$|RN\$|native[A-Z]|ExpoModulesCore_|REACT_NAVIGATION_|event$)/;

const names = (value: object) =>
  Object.getOwnPropertyNames(value)
    .filter((name) => !internal.test(name) && !['length', 'name', 'prototype', 'arguments', 'caller', 'constructor'].includes(name))
    .sort();

function describe(value: unknown): Described {
  const type = value === null ? 'null' : typeof value;
  if ((type !== 'object' && type !== 'function') || value === globalThis) return { type };
  const members = names(value as object);
  const prototype = type === 'function' ? (value as { prototype?: unknown }).prototype : Object.getPrototypeOf(value);
  const inherited = prototype && prototype !== Object.prototype ? names(prototype as object) : [];
  return { type, ...(members.length && { members }), ...(inherited.length && { prototype: inherited }) };
}

/** Each global a library could look for, with what it has. */
export function describeGlobals(): Globals {
  const scope = globalThis as unknown as Record<string, unknown>;
  return Object.fromEntries(names(scope).map((name) => [name, describe(scope[name])]));
}

/** How this runtime's globals differ from those a real build has on a phone, as recorded in globals.json. */
export function differencesFromPhone(): string[] {
  const phone = recorded.globals as Globals;
  const here = describeGlobals();
  return [...new Set([...Object.keys(phone), ...Object.keys(here)])]
    .sort()
    .filter((name) => JSON.stringify(phone[name]) !== JSON.stringify(here[name]))
    .map((name) => `${name}: a phone has ${JSON.stringify(phone[name])}, this has ${JSON.stringify(here[name])}`);
}
