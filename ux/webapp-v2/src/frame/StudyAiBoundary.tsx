import { Component, type ReactNode } from 'react';

import { Button } from '../components/Button';
import { CloseIcon } from '../components/icons';

type Props = { onFail: () => void; onClose: () => void; children: ReactNode };

/** Keeps a panel whose code couldn't be fetched, offline before it first loaded, from taking the app down with it. */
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
      <aside aria-label="Study AI" className="frame-study-ai-failed">
        <div className="frame-study-ai-failed-header">
          <Button variant="ghost" iconOnly aria-label="Close Study AI" onClick={this.props.onClose}>
            <CloseIcon size={16} />
          </Button>
        </div>
        <p role="alert">Study AI couldn’t load. Check your connection, then close it and open it again.</p>
      </aside>
    );
  }
}
