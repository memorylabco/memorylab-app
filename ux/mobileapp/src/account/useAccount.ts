import { useAuth } from '@/auth/AuthProvider';
import { HttpError } from '@/auth/api';
import { removeUserData } from '@/storage/content';
import { useWrite } from '@/storage/useContent';

export function useAccount() {
  const auth = useAuth();
  const write = useWrite();
  const userId = auth.user?.id;

  async function signOut() {
    if (!userId) return;
    write((db) => removeUserData(db, userId));
    await auth.signOut(userId);
  }

  return {
    user: auth.user,
    signOut,
    async deleteAccount() {
      const response = await auth.authorizedFetch('/account/delete', { method: 'POST' });
      if (response.status !== 204) throw new HttpError(response.status);
      await signOut();
    },
  };
}
