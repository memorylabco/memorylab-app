import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AlertDialog, AlertDialogClose } from './AlertDialog';
import { Button } from './Button';

function DeletePage({ onDelete = () => {} }) {
  return (
    <AlertDialog
      trigger={<Button variant="danger">Delete page…</Button>}
      title="Delete this page?"
      description="Its sub-pages are deleted too."
      actions={
        <>
          <AlertDialogClose>Cancel</AlertDialogClose>
          <AlertDialogClose variant="danger" onClick={onDelete}>
            Delete page
          </AlertDialogClose>
        </>
      }
    />
  );
}

describe('AlertDialog', () => {
  it('asks named by its title and described by its description', async () => {
    const user = userEvent.setup();
    render(<DeletePage />);

    await user.click(screen.getByRole('button', { name: 'Delete page…' }));

    const alert = await screen.findByRole('alertdialog', { name: 'Delete this page?' });
    expect(alert).toHaveAccessibleDescription('Its sub-pages are deleted too.');
  });

  it('stays open when the user clicks outside it', async () => {
    const user = userEvent.setup();
    render(<DeletePage />);

    await user.click(screen.getByRole('button', { name: 'Delete page…' }));
    await screen.findByRole('alertdialog');
    await user.click(document.body);

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('runs the chosen action and closes', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<DeletePage onDelete={onDelete} />);

    await user.click(screen.getByRole('button', { name: 'Delete page…' }));
    await user.click(await screen.findByRole('button', { name: 'Delete page' }));

    expect(onDelete).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('closes with Cancel without running the action', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<DeletePage onDelete={onDelete} />);

    await user.click(screen.getByRole('button', { name: 'Delete page…' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onDelete).not.toHaveBeenCalled();
  });
});
