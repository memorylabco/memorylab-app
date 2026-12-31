import { Link } from 'react-router';

import './Gone.css';

/** In place of a screen whose deck or note was deleted, or that this browser doesn't hold. */
export function Gone({ what, deleted }: { what: 'deck' | 'note'; deleted: boolean }) {
  return (
    <div className="gone">
      <h1>{deleted ? `This ${what} was deleted` : `This ${what} isn’t here`}</h1>
      <p>
        {deleted
          ? 'It was deleted on this device or another one.'
          : `This browser holds no ${what} at this address. It may have been deleted, or not have synced yet.`}
      </p>
      <Link to="/">Go to Home</Link>
    </div>
  );
}
