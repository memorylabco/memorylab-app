import type { Library } from './library';

export async function fillAccount(_: { email: string; password: string; library: Library; [setting: string]: unknown }, __: unknown): Promise<void> {}
