import { useAuth } from '@/auth/AuthProvider';
import { HttpError } from '@/auth/api';
import { removeUserData } from '@memorylab/storage';
import { clearFiles } from '@/storage/appDatabase';
import { useWrite } from '@/storage/useContent';
import { forgetSuggestions } from '@/suggestions/keptSuggestions';
import { forgetFirstSync } from '@/sync/firstSync';
import { haltSync, resumeSync } from '@/sync/useContentSync';
import { forgetAllWriting } from '@/writing/keptWriting';

export function useAccount() {
  const auth = useAuth();
  const write = useWrite();
  const userId = auth.user?.id;

  async function signOut() {
    if (!userId) return;
    void haltSync();
    write((db) => {
      db.transaction((tx) => {
        removeUserData(tx, userId);
        forgetFirstSync(tx, userId);
        forgetAllWriting(tx, userId);
        forgetSuggestions(tx, userId);
      });
      clearFiles(db);
    });
    try {
      await auth.signOut(userId);
    } catch (error) {
      resumeSync();
      throw error;
    }
  }

  return {
    user: auth.user,
    signOut,
    async deleteAccount() {
      // A push still on its way could otherwise land after the server has deleted everything.
      await haltSync();
      try {
        const response = await auth.authorizedFetch('/account/delete', { method: 'POST' });
        if (response.status !== 204) throw new HttpError(response.status);
      } catch (error) {
        resumeSync();
        throw error;
      }
      await signOut();
    },
  };
}
