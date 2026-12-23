export function RecoveryNotice() {
  return (
    <section className="rounded-[var(--radius-control)] border border-line bg-surface p-6">
      <h2 className="font-serif text-2xl text-ink">Account recovery</h2>
      <p className="mt-2 max-w-xl text-muted">
        If the authenticator is unavailable, sign in with the password and use
        an unused backup code. Email reset is unavailable until a sending domain
        is authorised. Monvra does not send a reset email.
      </p>
      <p className="mt-2 max-w-xl text-muted">
        If you can still sign in, authenticated password change remains
        available after the second factor succeeds.
      </p>
    </section>
  );
}
