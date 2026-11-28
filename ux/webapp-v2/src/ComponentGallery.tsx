import { Button } from './components/Button';
import { ThemeToggle } from './theme/ThemeToggle';
import './ComponentGallery.css';

// A page to look at the components in both themes until the screens use them.
export function ComponentGallery() {
  return (
    <main className="gallery">
      <header className="gallery-header">
        <h1>Components</h1>
        <ThemeToggle />
      </header>

      <section>
        <h2>Button</h2>
        <div className="gallery-row">
          <Button variant="primary">Save</Button>
          <Button variant="accent">Create deck</Button>
          <Button>Cancel</Button>
          <Button variant="danger">Delete deck</Button>
          <Button variant="danger-outline">Delete account…</Button>
          <Button variant="ghost">Skip</Button>
          <Button size="lg" variant="accent">
            Send them, then sign out
          </Button>
          <Button size="sm">Rename</Button>
          <Button disabled>Disabled</Button>
        </div>
      </section>
    </main>
  );
}
