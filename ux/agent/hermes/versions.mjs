import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const fromPhone = createRequire(new URL('../../mobileapp/package.json', import.meta.url));
const version = (name) => JSON.parse(readFileSync(fromPhone.resolve(`${name}/package.json`), 'utf8')).version;

/** The versions that decide what the phone gives JavaScript natively. */
export const versions = () => ({ 'react-native': version('react-native'), 'expo SDK': version('expo').split('.')[0] });
