import Image from "next/image";
import type { CSSProperties } from "react";
import photos from "./photos.json";

/** Which photo a dish name gets. The first match wins, so "Vada Pav" has to come before "Pav". */
const PHOTOS = photos.map((p) => ({ ...p, pattern: new RegExp(p.match, "i") }));

/** Shows what the dish looks like, not the restaurant's own plate. The dish name is always next to it, so there is no alt text. */
export function DishPhoto({ name, className }: { name: string; className?: string }) {
  const photo = PHOTOS.find((p) => p.pattern.test(name));
  if (!photo) return <CoveredPlate className={className} />;
  return <Image src={`/dishes/${photo.file}`} alt="" width={400} height={400} unoptimized className={`object-cover ${className ?? ""}`} />;
}

/** For a dish we have no photo of. */
function CoveredPlate({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 96 96" className={className}>
      <circle cx="48" cy="48" r="42.5" fill="#dfe3e6" /><circle cx="48" cy="48" r="28" fill="#cfd5d9" /><circle cx="48" cy="48" r="6" fill="#8b949a" />
    </svg>
  );
}

/** Our genie lives in a cooking pot and wears a chef's hat. */
export function GenieArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 260" className={className}>
      <ellipse cx="120" cy="246" rx="74" ry="9" fill="#2a1208" opacity=".2" />
      <g className="waft">
        <path d="M116 206c-30-6-10-28-34-42-22-13-32-34-26-58 6-25 32-40 64-40s60 16 65 41c5 25-9 44-30 57-22 13-6 36-39 42z" fill="#ffe1b8" />
        <path d="M150 164c-22 13-6 36-34 42-10-2-14-6-14-11 20 0 8-22 30-32 17-8 34-20 38-44 5 20-3 34-20 45z" fill="#ffc67d" />
        <path d="M62 128c-18 2-30-8-34-22" fill="none" stroke="#ffe1b8" strokeWidth="15" strokeLinecap="round" />
        <path d="M180 124c16-2 24-12 26-26" fill="none" stroke="#ffe1b8" strokeWidth="15" strokeLinecap="round" />
        <path d="M208 98 218 46" stroke="#7a3d1c" strokeWidth="6" strokeLinecap="round" />
        <ellipse cx="220" cy="37" rx="11" ry="15" fill="#7a3d1c" transform="rotate(11 220 37)" />
        <path d="M80 72c-20-2-24-32-2-35 4-22 34-28 44-14 16-12 42 0 38 20 20 6 12 30-6 30z" fill="#fff" />
        <path d="M80 62h76l-2 16c-22-6-50-6-72 0z" fill="#fff" stroke="#f0dfd3" strokeWidth="2" />
        <circle cx="98" cy="106" r="6" fill="#2a1208" /><circle cx="142" cy="106" r="6" fill="#2a1208" />
        <circle cx="100" cy="104" r="2" fill="#fff" /><circle cx="144" cy="104" r="2" fill="#fff" />
        <circle cx="84" cy="120" r="8" fill="#ff9a6b" opacity=".7" /><circle cx="156" cy="120" r="8" fill="#ff9a6b" opacity=".7" />
        <path d="M104 121c6 15 26 15 32 0z" fill="#8e210f" /><path d="M111 129c5 5 13 5 18 0-4-4-14-4-18 0z" fill="#ff7b6b" />
      </g>
      <path d="M46 202h148c4 30-22 46-74 46s-78-16-74-46z" fill="#3b1a0d" />
      <path d="M60 214c2 14 14 22 30 25" stroke="#7a4a35" strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="36" y="192" width="168" height="15" rx="7.5" fill="#5a2a17" />
      <path d="M38 200c-16 0-18 20-2 20M202 200c16 0 18 20 2 20" stroke="#5a2a17" strokeWidth="7" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** The mark: a pot with a twig of steam. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap font-display text-2xl font-extrabold leading-none tracking-tight ${className ?? ""}`}>
      <svg aria-hidden viewBox="0 0 32 32" className="size-9"><rect width="32" height="32" rx="9" fill="#ffb627" /><path d="M7 17h18c0 6-3 9-9 9s-9-3-9-9z" fill="#2a1208" /><path d="M16 14c-3-3 3-5 0-9M17 10c3 0 4-1 5-3-3-.5-4.5.5-5 3z" stroke="#b83404" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
      <span>Twiggy Genie</span>
    </span>
  );
}

export function Scooter({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg aria-hidden viewBox="0 0 48 36" className={className} style={style}>
      <rect x="3" y="6" width="15" height="13" rx="2.5" fill="#d63f05" /><path d="M7 12.5h7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 21h22l5-13h5" fill="none" stroke="#2a1208" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><path d="M33 9l6 19" stroke="#2a1208" strokeWidth="3" strokeLinecap="round" />
      <path d="M6 21h20l3 7H8z" fill="#ffb627" />
      {[12, 39].map((x) => <g key={x}><circle cx={x} cy="29" r="5.5" fill="#2a1208" /><circle cx={x} cy="29" r="2" fill="#fff" /></g>)}
    </svg>
  );
}
