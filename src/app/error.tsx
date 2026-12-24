"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="font-display text-3xl font-semibold">Twiggy can’t be reached just now</h1>
      <p className="mt-3 text-muted">Your cart and orders are safe. Wait a moment, then try again.</p>
      <button onClick={reset} className="mt-6 rounded-full bg-chili px-5 py-2.5 font-medium text-white hover:bg-chili-dark">
        Try again
      </button>
    </main>
  );
}
