import type { CSSProperties, ReactNode } from "react";

/** Every picture on the site, drawn in code: nothing to download, sharp at any size, and nobody else's photos. */

/** Spreads n things evenly over a plate, the way seeds sit in a sunflower. Always the same, so server and browser agree. */
const scatter = (n: number, spread: number, draw: (x: number, y: number, i: number) => ReactNode) =>
  Array.from({ length: n }, (_, i) => {
    const r = spread * Math.sqrt((i + 0.5) / n);
    return draw(Math.round(48 + r * Math.cos(i * 2.4)), Math.round(48 + r * Math.sin(i * 2.4)), i);
  });

const Plate = ({ rim = "#fff", inside = "#f7e9dd" }: { rim?: string; inside?: string }) => (
  <>
    <circle cx="48" cy="50" r="43" fill="#2a1208" opacity=".12" />
    <circle cx="48" cy="48" r="42.5" fill={rim} stroke="#2a1208" strokeOpacity=".14" />
    <circle cx="48" cy="48" r="35" fill={inside} />
  </>
);
const leaves = (n: number, spread = 24) => scatter(n, spread, (x, y, i) => <ellipse key={`l${i}`} cx={x} cy={y} rx="3.4" ry="1.8" fill="#3f9a3c" transform={`rotate(${i * 50} ${x} ${y})`} />);
const grains = (colours: string[], n = 60) => scatter(n, 31, (x, y, i) => <rect key={`g${i}`} x={x - 3} y={y - 1} width="6.5" height="2.4" rx="1.2" fill={colours[i % colours.length]} transform={`rotate(${i * 67} ${x} ${y})`} />);
const cubes = (fill: string, n = 7, size = 10) => scatter(n, 23, (x, y, i) => <rect key={`c${i}`} x={x - size / 2} y={y - size / 2} width={size} height={size} rx="2.5" fill={fill} stroke="#2a1208" strokeOpacity=".12" transform={`rotate(${i * 35} ${x} ${y})`} />);
const chunks = (fill: string, n = 6) => scatter(n, 21, (x, y, i) => <ellipse key={`k${i}`} cx={x} cy={y} rx="8" ry="6" fill={fill} stroke="#2a1208" strokeOpacity=".15" transform={`rotate(${i * 40} ${x} ${y})`} />);
const balls = (fill: string, shine: string, n = 5, r = 9) =>
  scatter(n, 21, (x, y, i) => <g key={`b${i}`}><circle cx={x} cy={y} r={r} fill={fill} /><circle cx={x - r / 3} cy={y - r / 3} r={r / 4} fill={shine} /></g>);
const swirl = (colour: string) => <path d="M30 50c4-16 30-18 34-4 3 12-16 18-22 9-4-7 8-12 12-6" fill="none" stroke={colour} strokeWidth="2.5" strokeLinecap="round" opacity=".75" />;

const steel = "#dfe3e6";
const clay = "#a9502c";
const curry = (sauce: string, on: ReactNode) => <><Plate rim={clay} inside={sauce} />{swirl("#fff1d6")}{on}{leaves(4, 27)}</>;
const rice = (colours: string[], on?: ReactNode) => <><Plate rim={steel} inside={colours[0]} />{grains(colours)}{on}{leaves(5)}</>;
const bun = (filling: ReactNode) => (
  <><Plate />
    <rect x="22" y="53" width="52" height="13" rx="6" fill="#e0953f" />{filling}
    <path d="M22 45c0-15 12-22 26-22s26 7 26 22z" fill="#f0ab52" />
    {[[38, 33], [48, 29], [58, 34], [44, 38], [54, 39]].map(([x, y]) => <ellipse key={`${x}`} cx={x} cy={y} rx="2" ry="1.2" fill="#fff1d6" />)}
  </>
);
const chutney = (x: number, y: number, fill: string) => <g><circle cx={x} cy={y} r="8.5" fill={steel} /><circle cx={x} cy={y} r="6.3" fill={fill} /></g>;

const DRAW: [RegExp, () => ReactNode][] = [
  [/dosa/i, () => <><Plate /><path d="M18 58 66 26c6-4 13 5 8 10L30 70c-8 6-19-6-12-12z" fill="#e39a3b" /><path d="M24 60 68 30M29 65 72 34" stroke="#b9681d" strokeWidth="2" strokeLinecap="round" opacity=".7" /><path d="M66 26c6-4 13 5 8 10-3 2-11-7-8-10z" fill="#f4c55f" />{chutney(33, 32, "#f6f3e6")}{chutney(64, 63, "#d5522b")}</>],
  [/idli/i, () => <><Plate />{[[36, 40], [57, 37], [45, 58]].map(([x, y]) => <g key={x}><circle cx={x} cy={y! + 2} r="12.5" fill="#ddd2c4" /><circle cx={x} cy={y} r="12.5" fill="#fffdf7" /></g>)}{chutney(66, 58, "#d5672b")}</>],
  [/vada$/i, () => <><Plate />{[[36, 40], [59, 42], [46, 61]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="12.5" fill="#c67a2c" /><circle cx={x} cy={y} r="9" fill="#dd9742" /><circle cx={x} cy={y} r="4" fill="#f7e9dd" /></g>)}</>],
  [/upma|khichdi/i, () => <><Plate rim={steel} inside="#efca72" />{grains(["#f7dc97", "#e2b14b", "#fff0c4"])}{cubes("#e2662e", 5, 5)}{leaves(6)}</>],
  [/biryani/i, () => <><Plate rim={clay} inside="#f0b84a" />{grains(["#fff3d2", "#f6a823", "#ffdf8c", "#e3772a"], 72)}{chunks("#a7532a", 4)}{leaves(7, 28)}</>],
  [/lemon rice/i, () => rice(["#f6d64c", "#ffeb8f", "#e8bd22"], cubes("#c67a2c", 6, 4))],
  [/jeera rice/i, () => rice(["#fdf7e8", "#fff", "#efe2c6"], cubes("#7a4a22", 8, 2.5))],
  [/fried rice/i, () => rice(["#f0c07a", "#ffe2ad", "#dc8f45"], cubes("#e2562e", 6, 5))],
  [/noodles/i, () => <><Plate rim="#c5321c" inside="#eebc62" />{[0, 40, 80, 120, 160].map((a) => <path key={a} d="M20 48c8-14 18 12 28 0s20 12 28 0M22 38c8-10 18 10 26 0s18 10 24 2" transform={`rotate(${a} 48 48)`} fill="none" stroke={a % 80 ? "#ffdf9d" : "#cf8a35"} strokeWidth="3" strokeLinecap="round" />)}{cubes("#e2562e", 5, 5)}{leaves(7)}</>],
  [/manchurian/i, () => curry("#8e3417", balls("#5f2210", "#c2683b", 6, 8))],
  [/chilli paneer|kadai paneer/i, () => curry("#c33d14", <>{cubes("#fff4dc", 7)}{scatter(4, 30, (x, y, i) => <path key={i} d={`M${x - 5} ${y}q5-7 10 0`} stroke="#4aa03f" strokeWidth="3" fill="none" strokeLinecap="round" />)}</>)],
  [/paneer butter/i, () => curry("#ee7322", cubes("#fff4dc", 7))],
  [/kung pao|chettinad|rogan|butter chicken/i, () => curry("#b8380f", chunks("#e08a45", 6))],
  [/dal/i, () => curry("#6b2f1c", <circle cx="58" cy="38" r="5" fill="#ffe39a" />)],
  [/pani puri/i, () => <><Plate />{balls("#dca044", "#fff0c9", 6, 10)}{scatter(6, 21, (x, y, i) => <circle key={`h${i}`} cx={x + 2} cy={y + 1} r="4.5" fill="#5c8f2c" />)}</>],
  [/bhature|paratha/i, () => <><Plate /><circle cx="42" cy="45" r="23" fill="#e8b061" />{scatter(9, 18, (x, y, i) => <circle key={i} cx={x - 6} cy={y - 3} r={2 + (i % 3)} fill="#bd7630" opacity=".75" />)}{chutney(68, 60, "#a5481c")}{chutney(66, 36, "#fbf6ea")}</>],
  [/bhel|sprouts/i, () => <><Plate rim={steel} inside="#edc778" />{balls("#fff0c4", "#fff", 14, 3.6)}{cubes("#d8402a", 7, 5)}{leaves(9)}</>],
  [/roll/i, () => <><Plate /><g transform="rotate(-32 48 48)"><rect x="16" y="35" width="60" height="25" rx="12" fill="#e9b566" /><rect x="16" y="35" width="32" height="25" rx="7" fill="#fff" /><path d="M20 41h24M20 48h24M20 55h24" stroke="#f4511e" strokeWidth="2.5" /><circle cx="70" cy="47.5" r="9" fill="#b8481c" /><path d="M65 45h9M66 50h8" stroke="#6fbf4c" strokeWidth="3" strokeLinecap="round" /></g></>],
  [/pav bhaji/i, () => <><Plate inside="#fff" /><circle cx="38" cy="52" r="19" fill="#cf4517" />{leaves(4, 14)}<rect x="33" y="47" width="9" height="8" rx="2" fill="#ffe39a" /><rect x="55" y="27" width="21" height="19" rx="7" fill="#eaa34b" /><rect x="58" y="50" width="20" height="19" rx="7" fill="#f0b05a" /></>],
  [/pav|dabeli/i, () => bun(<><rect x="19" y="45" width="58" height="9" rx="4.5" fill="#f6c342" /><path d="M20 45q5 7 10 0t10 0 10 0 10 0 14 0" fill="#57a843" /></>)],
  [/salad/i, () => <><Plate rim="#fff" inside="#9ccf64" />{scatter(12, 27, (x, y, i) => <ellipse key={i} cx={x} cy={y} rx="10" ry="6" fill={i % 2 ? "#4d9f3d" : "#7fc04f"} transform={`rotate(${i * 50} ${x} ${y})`} />)}{cubes("#fff4dc", 5, 8)}{scatter(4, 26, (x, y, i) => <circle key={`t${i}`} cx={x + 4} cy={y - 3} r="5" fill="#e23f2a" />)}</>],
  [/chicken bowl/i, () => <><Plate rim={steel} inside="#f8ecd2" />{grains(["#fff", "#f0ddb3"], 40)}<path d="M48 48V13a35 35 0 0 1 30 53z" fill="#6bb24a" />{scatter(4, 9, (x, y, i) => <rect key={i} x={x - 26} y={y + 2 + i * 2} width="28" height="6" rx="3" fill="#b9601f" />)}<circle cx="62" cy="36" r="6" fill="#e23f2a" /></>],
  [/gulab/i, () => <><Plate rim={steel} inside="#e9a03c" />{balls("#7a2f14", "#e0935f", 4, 11)}{leaves(3, 10)}</>],
  [/rasmalai/i, () => <><Plate rim={steel} inside="#ffe7a3" />{balls("#fff9e3", "#fff", 4, 11)}{leaves(6)}</>],
  [/custard/i, () => <><Plate rim={steel} inside="#ffdf80" />{cubes("#e2402e", 5, 7)}{balls("#7b3fa0", "#d3b1e6", 5, 4.5)}{leaves(4)}</>],
  [/brownie/i, () => <><Plate /><rect x="26" y="30" width="40" height="36" rx="5" fill="#4c2212" transform="rotate(-8 46 48)" /><rect x="26" y="27" width="40" height="32" rx="5" fill="#74371d" transform="rotate(-8 46 43)" /><circle cx="50" cy="39" r="11" fill="#fff6e2" /><path d="M41 38c4 5 6-3 10 2s6-2 9 1" stroke="#4c2212" strokeWidth="3" fill="none" strokeLinecap="round" /></>],
  [/chikki/i, () => <><Plate /><rect x="25" y="28" width="46" height="40" rx="5" fill="#c97a26" />{scatter(16, 22, (x, y, i) => <ellipse key={i} cx={x} cy={y} rx="4.5" ry="3" fill={i % 2 ? "#f3d08c" : "#e9b45c"} transform={`rotate(${i * 40} ${x} ${y})`} />)}<path d="M48 28v40M25 48h46" stroke="#9a5714" strokeWidth="2" /></>],
  [/fish/i, () => <><Plate /><path d="M20 48c10-17 34-17 44-3l12-10c-2 8-2 18 0 26L64 51c-10 14-34 14-44-3z" fill="#dc7d2b" /><path d="M36 39l5 18M45 38l5 20M54 40l3 15" stroke="#96440f" strokeWidth="2.5" strokeLinecap="round" /><circle cx="29" cy="46" r="2" fill="#2a1208" /><path d="M62 70a9 9 0 0 1 17-7z" fill="#ffe04d" /></>],
  [/prawn/i, () => curry("#e0611f", [[36, 40, 0], [60, 44, 130], [45, 62, 250]].map(([x, y, a]) => <path key={x} d="M-9 3a9 9 0 1 1 13 7" transform={`translate(${x} ${y}) rotate(${a})`} fill="none" stroke="#ffb59a" strokeWidth="7" strokeLinecap="round" />))],
  [/crab/i, () => curry("#cf5a1c", <g stroke="#8e210f" strokeWidth="3" fill="none" strokeLinecap="round"><path d="M34 50l-11-5M34 55l-11 3M62 50l11-5M62 55l11 3M36 42l-8-10M60 42l8-10" /><ellipse cx="48" cy="51" rx="15" ry="11" fill="#e2402a" stroke="none" /><circle cx="26" cy="29" r="5" fill="#e2402a" stroke="none" /><circle cx="70" cy="29" r="5" fill="#e2402a" stroke="none" /><circle cx="43" cy="47" r="1.8" fill="#fff" stroke="none" /><circle cx="53" cy="47" r="1.8" fill="#fff" stroke="none" /></g>)],
  [/thali/i, () => <><Plate rim="#c9ced2" inside="#e9ecee" />{([[30, 36, "#e0762a"], [48, 26, "#f6d64c"], [66, 36, "#5c9b3a"]] as const).map(([x, y, f]) => <g key={x}><circle cx={x} cy={y} r="10" fill="#fff" /><circle cx={x} cy={y} r="7.5" fill={f} /></g>)}<circle cx="38" cy="62" r="13" fill="#e8b061" /><ellipse cx="62" cy="61" rx="12" ry="9" fill="#fffdf4" /></>],
];
const COVERED = () => <><Plate rim={steel} inside="#eef1f3" /><circle cx="48" cy="48" r="28" fill="#cfd5d9" /><circle cx="48" cy="48" r="6" fill="#8b949a" /></>;

export function DishArt({ name, className }: { name: string; className?: string }) {
  const base = name.replace(/\s*\(.*\)$/, "");
  const draw = DRAW.find(([pattern]) => pattern.test(base))?.[1] ?? COVERED;
  return <svg aria-hidden viewBox="0 0 96 96" className={className}>{draw()}</svg>;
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
