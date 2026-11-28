export function IconButton({ icon: Icon, label, ...props }) {
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} {...props}>
      <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}
