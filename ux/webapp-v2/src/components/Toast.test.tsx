import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { ToastProvider, useToast } from './Toast';

function ArchiveDeck({ onUndo = () => {} }) {
  const toast = useToast();
  return (
    <Button
      onClick={() =>
        toast.show({
          title: 'Cell Biology archived. It won’t come up in revision.',
          action: { label: 'Undo', onClick: onUndo },
        })
      }
    >
      Archive deck
    </Button>
  );
}

function renderApp(onUndo?: () => void) {
  return render(
    <ToastProvider>
      <ArchiveDeck onUndo={onUndo} />
    </ToastProvider>,
  );
}

const message = 'Cell Biology archived. It won’t come up in revision.';

afterEach(() => {
  vi.useRealTimers();
});

describe('Toast', () => {
  it('shows a message with its action, and the action runs and dismisses it', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    renderApp(onUndo);

    await user.click(screen.getByRole('button', { name: 'Archive deck' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    expect(onUndo).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
  });

  it('goes away by itself after a few seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Archive deck' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    await waitFor(() => expect(screen.queryByText(message)).not.toBeInTheDocument());
  });

  it('is announced to screen readers', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(screen.getByRole('button', { name: 'Archive deck' }));

    const region = await screen.findByRole('region', { name: /notifications/i });
    expect(region).toHaveTextContent(message);
  });
});
