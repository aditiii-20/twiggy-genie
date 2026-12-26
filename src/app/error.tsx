"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="font-display text-4xl font-extrabold leading-tight">Oops, we dropped the ladle.</h1>
      <p className="mt-3 text-muted">Twiggy can’t be reached just now. Your cart and orders are safe. Wait a moment, then try again.</p>
      <button onClick={reset} className="mt-6 rounded-xl bg-chili px-5 py-2.5 font-bold text-white hover:bg-chili-dark">
        Try again
      </button>
    </main>
  );
}
