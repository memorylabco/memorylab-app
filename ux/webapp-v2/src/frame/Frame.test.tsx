import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider';
import { ToastProvider } from '../components/Toast';
import { routes, screens } from '../routes';
import { StorageProvider } from '../storage/StorageProvider';
import { asDrawn } from '../test/asDrawn';
import { signedInServices } from '../test/renderApp';
import { studyAiLoaded } from '../test/studyAiLoaded';
import { testStorage } from '../test/testStorage';
import { Frame } from './Frame';
import type { FrameData } from './frameData';

// Resolves once the frame shows, which waits for storage to say the first sync has finished.
async function openApp(path = '/', table: RouteObject[] = routes) {
  const router = createMemoryRouter(table, { initialEntries: [path] });
  const view = render(
    <StorageProvider storage={testStorage().storage}>
      <ToastProvider>
        <AuthProvider services={signedInServices()}>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </StorageProvider>,
  );
  await screen.findByRole('banner');
  return { router, ...view };
}

function onPlatform(platform: string) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
}

const sidebar = () => screen.queryByRole('navigation', { name: 'Main' });
const heading = () => screen.getByRole('heading', { level: 1 });

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('hiding the sidebar', () => {
  it('⌘\\ hides the sidebar completely on a Mac and brings it back, and Ctrl+\\ does nothing there', async () => {
    onPlatform('MacIntel');
    const user = userEvent.setup();
    await openApp();

    await user.keyboard('{Control>}\\{/Control}');
    expect(sidebar()).toBeInTheDocument();

    await user.keyboard('{Meta>}\\{/Meta}');
    expect(sidebar()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New note' })).toBeInTheDocument();

    await user.keyboard('{Meta>}\\{/Meta}');
    expect(sidebar()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).not.toBeInTheDocument();
  });

  it('Ctrl+\\ hides and shows the sidebar on Windows, where ⌘ is not a shortcut key', async () => {
    onPlatform('Win32');
    const user = userEvent.setup();
    await openApp();

    await user.keyboard('{Meta>}\\{/Meta}');
    expect(sidebar()).toBeInTheDocument();

    await user.keyboard('{Control>}\\{/Control}');
    expect(sidebar()).not.toBeInTheDocument();

    await user.keyboard('{Control>}\\{/Control}');
    expect(sidebar()).toBeInTheDocument();
  });

  it('works from inside a text field', async () => {
    onPlatform('Win32');
    const user = userEvent.setup();
    await openApp('/', withFixtureScreen());

    await user.click(screen.getByRole('textbox', { name: 'Title' }));
    await user.keyboard('{Control>}\\{/Control}');

    expect(sidebar()).not.toBeInTheDocument();
  });

  it('moves focus between Hide sidebar and Show sidebar when you use the buttons', async () => {
    const user = userEvent.setup();
    await openApp();

    await user.click(screen.getByRole('button', { name: /^Hide sidebar/ }));
    expect(sidebar()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show sidebar' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    expect(sidebar()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hide sidebar/ })).toHaveFocus();
  });

  it('stays hidden after a reload, and shown once shown again', async () => {
    const user = userEvent.setup();
    const first = await openApp();
    await user.click(screen.getByRole('button', { name: /^Hide sidebar/ }));
    first.unmount();

    const second = await openApp();
    expect(sidebar()).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    second.unmount();

    await openApp();
    expect(sidebar()).toBeInTheDocument();
  });
});

describe('Skip to content', () => {
  it('is the first Tab on a screen, and goes past the sidebar and top bar to what the screen holds', async () => {
    const user = userEvent.setup();
    const { router } = await openApp('/', withFixtureScreen());

    await user.tab();
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
    await user.tab();

    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    expect(router.state.location).toMatchObject({ pathname: '/', hash: '' });
  });
});

describe('the New note button', () => {
  it.each([{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }])('leaves a click with %o to the browser, which opens another tab or window', async (click) => {
    const { router } = await openApp('/connections');

    const left = fireEvent.click(screen.getByRole('link', { name: /^New note/ }), click);

    expect(left).toBe(true);
    expect(router.state.location.pathname).toBe('/connections');
  });
});

describe('N for a new note', () => {
  it('starts a new note when you are not typing', async () => {
    const user = userEvent.setup();
    const { router } = await openApp('/connections');

    await user.keyboard('n');

    expect(router.state.location.pathname).toBe('/notes/new');
    expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('');
  });

  it('types an n into an input, a textarea or an editable area instead', async () => {
    const user = userEvent.setup();
    const { router } = await openApp('/', withFixtureScreen());

    for (const name of ['Title', 'Summary', 'Body']) {
      await user.click(screen.getByRole('textbox', { name }));
      await user.keyboard('n');
      expect(router.state.location.pathname).toBe('/');
    }
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('n');
    expect(screen.getByRole('textbox', { name: 'Summary' })).toHaveValue('n');
    expect(screen.getByRole('textbox', { name: 'Body' })).toHaveTextContent('n');
  });

  it('does nothing while a dialog covers the page', async () => {
    const user = userEvent.setup();
    const { router } = await openApp('/revision');
    await screen.findByRole('dialog', { name: 'Start revision' });

    await user.keyboard('n');

    expect(router.state.location.pathname).toBe('/revision');
  });

  it('starts a new note from the sidebar shown over the screen, which says N does', async () => {
    onPlatform('MacIntel');
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1024);
    const user = userEvent.setup();
    const { router } = await openApp('/connections');
    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    await screen.findByRole('dialog', { name: 'Sidebar' });

    await user.keyboard('n');

    expect(router.state.location.pathname).toBe('/notes/new');
  });

  it('does nothing while another dialog is open over the sidebar shown over the screen', async () => {
    onPlatform('MacIntel');
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1024);
    const user = userEvent.setup();
    const { router } = await openApp('/connections');
    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    await screen.findByRole('dialog', { name: 'Sidebar' });
    const quiz = document.body.appendChild(document.createElement('div'));
    quiz.setAttribute('role', 'dialog');

    await user.keyboard('n');
    quiz.remove();

    expect(router.state.location.pathname).toBe('/connections');
  });

  it('leaves ⌘N and Ctrl+N to the browser', async () => {
    const user = userEvent.setup();
    const { router } = await openApp('/connections');

    await user.keyboard('{Meta>}n{/Meta}{Control>}n{/Control}');

    expect(router.state.location.pathname).toBe('/connections');
  });
});

describe('⌘K for search', () => {
  it('opens search when pressed the moment the app is drawn', async () => {
    onPlatform('MacIntel');
    asDrawn('header.top-bar', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true })));

    await openApp();

    expect(await screen.findByRole('dialog', { name: 'Search' })).toBeInTheDocument();
  });

  it('opens search on a Mac, where typing n into it stays in the search', async () => {
    onPlatform('MacIntel');
    const user = userEvent.setup();
    const { router } = await openApp('/archive');

    await user.keyboard('{Meta>}k{/Meta}');

    const search = screen.getByRole('dialog', { name: 'Search' });
    const field = within(search).getByRole('combobox', { name: 'Search notes, decks and pages' });
    expect(field).toHaveFocus();
    await user.keyboard('n');
    expect(field).toHaveValue('n');
    expect(router.state.location.pathname).toBe('/archive');
  });

  it('opens with Ctrl+K on Windows, and from the Search buttons', async () => {
    onPlatform('Win32');
    const user = userEvent.setup();
    await openApp();

    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Search' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Search/ }));
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument();
  });

  it('shows Ctrl rather than ⌘ in the hints on Windows', async () => {
    onPlatform('Win32');
    await openApp();

    expect(screen.getByRole('button', { name: /^Search/ })).toHaveTextContent('Ctrl K');
  });
});

describe('the screens', () => {
  it('opens each screen at its path, inside the sidebar and top bar', async () => {
    const paths = {
      '/notes': 'All notes',
      '/connections': 'Connections',
      '/archive': 'Archive',
      '/nowhere': 'Not found',
    };
    for (const [path, name] of Object.entries(paths)) {
      const { unmount } = await openApp(path);
      expect(heading(), path).toHaveTextContent(name);
      expect(sidebar(), path).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }), path).toBeInTheDocument();
      unmount();
    }
  });

  it('opens a new note, a note, a deck, a new page, a new sub-page and a page at their paths, inside the sidebar and top bar', async () => {
    const paths = {
      '/notes/new': 'New note',
      '/notes/n1': 'Note',
      '/decks/d1': 'Deck',
      '/pages/new': 'Untitled',
      '/pages/p1/new': 'Untitled',
      '/pages/p1': 'Page',
    };
    for (const [path, name] of Object.entries(paths)) {
      const { unmount } = await openApp(path);
      const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect(within(trail).getByText(name), path).toHaveAttribute('aria-current', 'page');
      expect(sidebar(), path).toBeInTheDocument();
      unmount();
    }
  });

  it('follows the sidebar, marking where you are in the sidebar and the breadcrumbs', async () => {
    const user = userEvent.setup();
    await openApp();

    await user.click(screen.getByRole('link', { name: /^All notes/ }));

    expect(heading()).toHaveTextContent('All notes');
    expect(screen.getByRole('link', { name: /^All notes/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByText('All notes')).toHaveAttribute('aria-current', 'page');
  });

  it("shows a deck's topic and a page's parents in the breadcrumbs", async () => {
    const { unmount } = await openApp('/decks/verbs', framed(screens));
    const crumbs = () => within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('listitem');
    expect(crumbs().map((crumb) => crumb.textContent)).toEqual(['Decks', 'Languages', 'Spanish', 'Spanish verbs']);
    unmount();

    await openApp('/pages/atp', framed(screens));
    expect(crumbs().map((crumb) => crumb.textContent)).toEqual(['Pages', 'Thesis reading', 'Week 3', 'ATP synthase']);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Week 3' })).toHaveAttribute('href', '/pages/week-3');
  });
});

describe('Study AI', () => {
  it('opens and closes the Study AI panel', async () => {
    const user = userEvent.setup();
    await openApp();

    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    expect(screen.getByRole('complementary', { name: 'Study AI' })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: /Study AI/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close Study AI' }));
    expect(screen.queryByRole('complementary', { name: 'Study AI' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Open Study AI' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    await studyAiLoaded();
    await user.click(screen.getByRole('button', { name: 'Close Study AI' }));
    expect(screen.queryByRole('complementary', { name: 'Study AI' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Study AI' })).toHaveFocus();
  }, 30_000);

  it('keeps the focus on its close button as the rest of the panel loads', async () => {
    const user = userEvent.setup();
    await openApp();
    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    act(() => screen.getByRole('button', { name: 'Close Study AI' }).focus());

    await studyAiLoaded();

    expect(screen.getByRole('button', { name: 'Close Study AI' })).toHaveFocus();
  }, 30_000);

  it('opens offline, where nothing can be asked, with the focus on its close button', async () => {
    const user = userEvent.setup();
    await openApp('/', framed(screens, { ...fixture, sync: 'offline' }));

    await user.click(screen.getByRole('button', { name: 'Study AI is offline' }));

    expect(screen.getByRole('button', { name: 'Close Study AI' })).toHaveFocus();
  });
});

describe('Study AI in a window too narrow for the sidebar, the screen and the panel', () => {
  const resizeTo = (width: number) =>
    act(() => {
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
      window.dispatchEvent(new Event('resize'));
    });
  const panel = () => screen.queryByRole('complementary', { name: 'Study AI' });

  async function openStudyAi(width: number, table = framed(screens)) {
    onPlatform('MacIntel');
    const user = userEvent.setup();
    resizeTo(width);
    const view = await openApp('/', table);
    await user.click(screen.getByRole('button', { name: 'Open Study AI' }));
    return { user, ...view };
  }

  it('hides the sidebar while the panel is open, and brings it back once the panel closes', async () => {
    const { user } = await openStudyAi(1279);
    expect(panel()).toBeInTheDocument();
    expect(sidebar()).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close Study AI' }));

    expect(sidebar()).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show sidebar' })).not.toBeInTheDocument();
  });

  it('keeps the sidebar beside the panel in a window wide enough for both, following the window as it changes', async () => {
    await openStudyAi(1280);
    expect(sidebar()).toBeInTheDocument();

    resizeTo(1000);
    expect(sidebar()).not.toBeInTheDocument();

    resizeTo(1280);
    expect(sidebar()).toBeInTheDocument();
    expect(panel()).toBeInTheDocument();
  });

  it('shows the sidebar over the screen until you follow one of its links, keeping the panel open', async () => {
    const { user, router } = await openStudyAi(1024);

    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    const over = await screen.findByRole('dialog', { name: 'Sidebar' });
    await user.click(within(over).getByRole('link', { name: 'Archive' }));

    expect(router.state.location.pathname).toBe('/archive');
    await waitFor(() => expect(sidebar()).not.toBeInTheDocument());
    expect(panel()).toBeInTheDocument();
  });

  it('closes the sidebar shown over the screen with Escape, Hide sidebar and ⌘\\, giving focus back to Show sidebar', async () => {
    const { user } = await openStudyAi(1024);
    const closings = [
      () => user.keyboard('{Escape}'),
      () => user.click(screen.getByRole('button', { name: 'Hide sidebar' })),
      () => user.keyboard('{Meta>}\\{/Meta}'),
    ];

    for (const close of closings) {
      await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
      expect(await screen.findByRole('dialog', { name: 'Sidebar' })).toBeInTheDocument();
      await close();
      await waitFor(() => expect(sidebar()).not.toBeInTheDocument());
      expect(screen.getByRole('button', { name: 'Show sidebar' })).toHaveFocus();
    }
    expect(panel()).toBeInTheDocument();
  });

  it('gives focus back to the text you were typing in when ⌘\\ shows the sidebar and hides it again', async () => {
    const { user } = await openStudyAi(1024, withFixtureScreen());
    await user.click(screen.getByRole('textbox', { name: 'Title' }));

    await user.keyboard('{Meta>}\\{/Meta}');
    expect(await screen.findByRole('dialog', { name: 'Sidebar' })).toBeInTheDocument();
    await user.keyboard('{Meta>}\\{/Meta}');
    await waitFor(() => expect(sidebar()).not.toBeInTheDocument());

    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
  });

  it('leaves the cursor where the screen its link opens puts it', async () => {
    const opened = { path: 'archive', element: <input aria-label="First field" autoFocus /> };
    const { user } = await openStudyAi(1024, framed([{ index: true, element: null }, opened]));
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));

    await user.click(within(await screen.findByRole('dialog', { name: 'Sidebar' })).getByRole('link', { name: 'Archive' }));
    await waitFor(() => expect(sidebar()).not.toBeInTheDocument());

    expect(screen.getByRole('textbox', { name: 'First field' })).toHaveFocus();
  });

  it('keeps ⌘\\ from showing the sidebar over another dialog', async () => {
    const { user } = await openStudyAi(1024);
    const quiz = document.body.appendChild(document.createElement('div'));
    quiz.setAttribute('role', 'dialog');

    await user.keyboard('{Meta>}\\{/Meta}');
    quiz.remove();

    expect(sidebar()).not.toBeInTheDocument();
  });

  it('opens search from the sidebar shown over the screen, with the cursor in it', async () => {
    const { user } = await openStudyAi(1024);
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    const over = await screen.findByRole('dialog', { name: 'Sidebar' });

    await user.click(within(over).getByRole('button', { name: /^Search/ }));

    const search = await screen.findByRole('dialog', { name: 'Search' });
    await waitFor(() => expect(sidebar()).not.toBeInTheDocument());
    expect(within(search).getByRole('combobox', { name: 'Search notes, decks and pages' })).toHaveFocus();
  });

  it('leaves the sidebar hidden once the panel closes if you had hidden it', async () => {
    const { user } = await openStudyAi(1280);
    await user.click(screen.getByRole('button', { name: 'Hide sidebar' }));
    resizeTo(1024);
    await user.click(screen.getByRole('button', { name: 'Show sidebar' }));
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Close Study AI' }));

    expect(sidebar()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show sidebar' })).toBeInTheDocument();
  });
});

const fixture: FrameData = {
  due: 6,
  notes: 40,
  sync: 'synced',
  deckGroups: [{ topicId: 'spanish', path: ['Languages', 'Spanish'], decks: [{ id: 'verbs', title: 'Spanish verbs', due: 6 }] }],
  pages: [
    {
      id: 'thesis',
      title: 'Thesis reading',
      children: [{ id: 'week-3', title: 'Week 3', children: [{ id: 'atp', title: 'ATP synthase', children: [] }] }],
    },
  ],
};

function framed(children: RouteObject[], data = fixture): RouteObject[] {
  return [{ element: <Frame data={data} />, children }];
}

function withFixtureScreen(): RouteObject[] {
  return framed([
    {
      index: true,
      element: (
        <>
          <input aria-label="Title" />
          <textarea aria-label="Summary" />
          <div role="textbox" aria-label="Body" contentEditable suppressContentEditableWarning />
        </>
      ),
    },
  ]);
}
