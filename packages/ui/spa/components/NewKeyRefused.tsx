/** Under a form that asks for a key: why the one given was not used. */
export function NewKeyRefused({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="pt-2 text-sm text-fg-error-on-surface">
      {message}
    </p>
  );
}
