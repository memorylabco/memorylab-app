import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';
import { Dialog, DialogClose } from './Dialog';

function NewDeck() {
  return (
    <Dialog
      trigger={<Button>New deck</Button>}
      title="New deck"
      footer={
        <>
          <DialogClose>Cancel</DialogClose>
          <Button variant="accent">Create deck</Button>
        </>
      }
    >
      <label>
        Name <input />
      </label>
    </Dialog>
  );
}

describe('Dialog', () => {
  it('opens named by its title and moves focus inside', async () => {
    const user = userEvent.setup();
    render(<NewDeck />);

    await user.click(screen.getByRole('button', { name: 'New deck' }));

    const dialog = await screen.findByRole('dialog', { name: 'New deck' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
  });

  it('stays open on Enter pressed as soon as it opens', async () => {
    const user = userEvent.setup();
    render(<NewDeck />);
    await user.click(screen.getByRole('button', { name: 'New deck' }));
    const dialog = await screen.findByRole('dialog', { name: 'New deck' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Enter}');

    expect(screen.getByRole('dialog', { name: 'New deck' })).toBeInTheDocument();
  });

  it('leaves the cursor in a field that takes it', async () => {
    render(
      <Dialog open title="New deck">
        <input aria-label="Name" autoFocus />
      </Dialog>,
    );

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
  });

  it.each([
    ['Escape', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['its close button', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close' }))],
    ['Cancel', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
  ])('closes with %s and returns focus to the button that opened it', async (_how, close) => {
    const user = userEvent.setup();
    render(<NewDeck />);
    const trigger = screen.getByRole('button', { name: 'New deck' });

    await user.click(trigger);
    await screen.findByRole('dialog', { name: 'New deck' });
    await close(user);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('submits its fields with Enter, or with the submit button in its footer', async () => {
    const user = userEvent.setup();
    const sent: string[] = [];
    render(
      <Dialog
        open
        title="New deck"
        onSubmit={(event) => {
          event.preventDefault();
          sent.push(new FormData(event.currentTarget).get('name') as string);
        }}
        footer={
          <Button type="submit" variant="accent">
            Create deck
          </Button>
        }
      >
        <label>
          Name <input name="name" />
        </label>
        <label>
          Topic <input name="topic" />
        </label>
      </Dialog>,
    );

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sleep{Enter}');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));

    expect(sent).toEqual(['Sleep', 'Sleep']);
  });
});
