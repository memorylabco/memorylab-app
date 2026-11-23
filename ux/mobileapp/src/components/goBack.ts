import type { Href, useRouter } from 'expo-router';

// A screen opened from a link has nothing to go back to.
export function goBack(router: ReturnType<typeof useRouter>, fallback: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
