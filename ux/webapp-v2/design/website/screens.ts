import type { Device } from './parts';

export type Status = 'new' | 'changed';
export type Page = { id: string; label: string; title: string; address: string; status: Status; about: string };
export type Screen = { id: string; page: Page; device: Device };

export const width: Record<Device, number> = { desktop: 1280, phone: 390 };

export const pages: Page[] = [
  { id: 'home', label: 'S1', title: 'Home', address: '/', status: 'new', about: 'Replaces today’s landing page: one note’s first year, then connecting, revising, Study AI, Autopilot or Copilot, both apps, and saving from elsewhere.' },
  { id: 'get', label: 'S2', title: 'Get Memory Lab', address: '/get', status: 'new', about: 'Where every “Get Memory Lab” goes: the web app, both stores, and v1’s Chrome extension with how it fits.' },
  { id: 'connectors', label: 'S3', title: 'Claude and ChatGPT', address: '/connectors', status: 'changed', about: 'Today’s page in the new look. Its copy stays, with one new part: what happens to a saved note.' },
  { id: 'whats-new', label: 'S4', title: 'What’s new', address: '/whats-new', status: 'new', about: 'For people who used the old Memory Lab: what stays, what’s new and what moved.' },
  { id: 'docs', label: 'S5', title: 'Docs', address: '/docs', status: 'changed', about: 'The docs’ index, regrouped around v2.' },
  { id: 'article', label: 'S6', title: 'A docs page', address: '/docs/revision', status: 'changed', about: 'One article written in full, as the model for the rest, with the live revision session in it.' },
  { id: 'policy', label: 'S7', title: 'A policy page', address: '/privacy-policy', status: 'changed', about: 'The layout for the privacy policy and the terms. The text stays as it is online, and only its opening is drawn.' },
];

export const pageById = new Map(pages.map((page) => [page.id, page]));

const devices: Device[] = ['desktop', 'phone'];
export const screens: Screen[] = pages.flatMap((page) => devices.map((device) => ({ id: `${page.id}-${device}`, page, device })));
export const screenById = new Map(screens.map((screen) => [screen.id, screen]));
