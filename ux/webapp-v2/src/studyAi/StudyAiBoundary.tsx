import { Component, type ReactNode } from 'react';

import { useWhyUnfetched } from '../update/unfetched';

/** Says Study AI couldn't load, and why once that is known. */
export function NotFetched() {
  const why = useWhyUnfetched();
  return (
    <p role="alert" className="study-ai-failed">
      Study AI couldn’t load.
      {why === 'replaced' && ' Memory Lab was updated, so reload this page to use it.'}
      {why === 'connection' && ' Check your connection, then close it and open it again.'}
    </p>
  );
}

type Props = { onFail: () => void; children: ReactNode };

/** Keeps a panel whose code couldn't be fetched, offline or after a new release, from taking the app down with it. */
export class StudyAiBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFail();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="study-ai-body">
        <NotFetched />
      </div>
    );
  }
}
