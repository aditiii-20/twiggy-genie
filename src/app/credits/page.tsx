import type { Metadata } from "next";
import Link from "next/link";
import photos from "../genie/photos.json";

export const metadata: Metadata = { title: "Photo credits | Twiggy Genie" };

/** Most of these licences ask for the author, a link and a note of what we changed. */
export default function Credits() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
      <Link href="/" className="font-semibold text-chili-dark underline underline-offset-4">Back to Twiggy Genie</Link>
      <h1 className="mt-6 font-display text-4xl font-extrabold leading-tight">Compliments to the photographers</h1>
      <p className="mt-2 text-muted">These photos come from Wikimedia Commons. We cropped them to a square and made them smaller. Each cropped photo keeps the licence of its original. They show what a dish looks like, not a particular restaurant’s plate.</p>
      <ul className="mt-8 space-y-4">
        {photos.map((p) => (
          <li key={p.file}>
            <a href={p.source} className="font-medium underline underline-offset-4">{p.title}</a>
            <span className="block text-sm text-muted">By {p.author}, {p.licenseUrl ? <a href={p.licenseUrl} className="underline underline-offset-4">{p.license}</a> : p.license}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
