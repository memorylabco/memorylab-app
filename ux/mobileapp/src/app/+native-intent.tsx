// Firebase may wrap its action link in a hosting link's `link` parameter.
function emailSignInCode(url: string, depth = 0): string | null {
  let params: URLSearchParams;
  try {
    params = new URL(url).searchParams;
  } catch {
    return null;
  }
  const oobCode = params.get('oobCode');
  if (params.get('mode') === 'signIn' && oobCode) return oobCode;
  const inner = params.get('link') ?? params.get('deep_link_id');
  return inner && depth < 2 ? emailSignInCode(inner, depth + 1) : null;
}

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  const oobCode = emailSignInCode(path);
  return oobCode ? `/email-link?oobCode=${encodeURIComponent(oobCode)}` : path;
}
