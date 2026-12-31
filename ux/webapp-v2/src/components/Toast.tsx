import { Toast as BaseToast } from '@base-ui/react/toast';
import { useMemo, type ReactNode } from 'react';
import './Toast.css';

export type ToastOptions = {
  title: ReactNode;
  action?: { label: string; onClick: () => void };
  timeout?: number;
  /** Called once the toast closes, however it closes. */
  onClose?: () => void;
};

/** A title as a message names it, cut short so what the message says of it stays in sight. */
export function shortTitle(title: string) {
  const characters = [...title];
  return characters.length > 60 ? `${characters.slice(0, 60).join('').trimEnd()}…` : title;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <BaseToast.Provider>
      {children}
      <BaseToast.Portal>
        <BaseToast.Viewport className="ml-toast-viewport">
          <Toasts />
        </BaseToast.Viewport>
      </BaseToast.Portal>
    </BaseToast.Provider>
  );
}

function Toasts() {
  const { toasts } = BaseToast.useToastManager();
  return toasts.map((toast) => (
    <BaseToast.Root key={toast.id} toast={toast} className="ml-toast">
      <BaseToast.Content className="ml-toast-content">
        <BaseToast.Title className="ml-toast-title" />
        {toast.actionProps && <BaseToast.Action className="ml-toast-action" />}
      </BaseToast.Content>
    </BaseToast.Root>
  ));
}

export function useToast() {
  const manager = BaseToast.useToastManager();
  return useMemo(
    () => ({
      show({ title, action, timeout, onClose }: ToastOptions) {
        const id: string = manager.add({
          title,
          timeout,
          onClose,
          actionProps: action && {
            children: action.label,
            onClick: (event) => {
              // A double press's second click lands on the message that takes the closed one's place.
              if (event.detail > 1) return;
              action.onClick();
              manager.close(id);
            },
          },
        });
        return id;
      },
      close: (id: string) => manager.close(id),
    }),
    [manager],
  );
}
