export function buttonClassName(variant = "primary", className = "") {
  return `button button-${variant} ${className}`.trim();
}
export function Button({ variant = "primary", className, ...props }) {
  return <button type="button" className={buttonClassName(variant, className)} {...props} />;
}
