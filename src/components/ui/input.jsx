// The caller supplies a visible label and associates help/errors with aria-describedby.
export function Input({ className = "", ...props }) {
  return <input className={`input ${className}`.trim()} {...props} />;
}
