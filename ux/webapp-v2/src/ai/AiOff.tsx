import { useAuth } from '../auth/AuthProvider';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { useStorage } from '../storage/StorageProvider';

/** Turns AI on, where a screen says it is off. */
export function TurnOnAi() {
  const { user } = useAuth();
  const storage = useStorage();
  const toast = useToast();
  const turnOn = () =>
    user && storage.write('answerAi', user.id, true).catch(() => toast.show({ title: 'Couldn’t save that setting. Try again.' }));
  return (
    <Button size="sm" onClick={() => void turnOn()}>
      Turn on AI
    </Button>
  );
}
