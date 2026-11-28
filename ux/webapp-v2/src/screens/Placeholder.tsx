import './Placeholder.css';

// Stands in for a screen until its own issue builds it.
export function Placeholder({ title }: { title: string }) {
  return (
    <div className="screen-placeholder">
      <h1>{title}</h1>
    </div>
  );
}
