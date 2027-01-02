/**
 * Whether an address belongs to an account made for the App Store's and Google Play's reviewers. `hashes` names them
 * by the SHA-256 of each address in lower case, as hex, with commas between.
 */
export async function isStoreReviewer(address: string, hashes: string, sha256: (text: string) => Promise<string>): Promise<boolean> {
  const hash = await sha256(address.trim().toLowerCase());
  return hashes.split(',').some((each) => each.trim().toLowerCase() === hash);
}
