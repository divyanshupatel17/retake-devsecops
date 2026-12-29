import type { ReactElement } from 'react';

// Draws a template (camera move, light, product) as an SVG storyboard.

const COLOURS: Record<string, [main: string, dark: string, light: string]> = {
  Kitchen: ['#d8492c', '#97301b', '#f7c9b8'], Skincare: ['#f0a58c', '#a65a45', '#fff1ea'], Footwear: ['#2f6bd6', '#1c4389', '#f5f7fb'],
  Toys: ['#f2a91c', '#d8492c', '#2f6bd6'], Stationery: ['#2f8a68', '#1c5942', '#e9f5ee'], Coffee: ['#f4efe6', '#7a4b30', '#c9b79d'],
  Furniture: ['#cc8542', '#7d4a1d', '#efc696'], Bags: ['#15807a', '#0c4f4b', '#c6e8e3'], Audio: ['#3b3d44', '#1d1e22', '#9a9da6'],
  Garden: ['#4c9a49', '#b65a36', '#93c96f'], Pets: ['#d95f7c', '#93324b', '#fbdde4'], Fitness: ['#50555f', '#2b2e35', '#ffc933'], Demo: ['#26272b', '#111214', '#ffffff'],
};

// Centred on x = 0, standing on y = 0.
const PRODUCTS: Record<string, (main: string, dark: string, light: string) => ReactElement> = {
  Kitchen: (m, d, l) => <><rect x="-28" y="-20" width="56" height="5" rx="2.5" fill={d} /><rect x="-20" y="-25" width="40" height="25" rx="4" fill={m} /><rect x="-22" y="-29" width="44" height="5" rx="2.5" fill={d} /><circle cy="-32" r="3" fill={d} /><rect x="-15" y="-20" width="4" height="14" rx="2" fill={l} /></>,
  Skincare: (m, d, l) => <><path d="M-5 -46h15v4h-7v5h-8z" fill={d} /><rect x="-5" y="-38" width="10" height="6" fill={d} /><rect x="-12" y="-33" width="24" height="33" rx="5" fill={m} /><rect x="-8" y="-23" width="16" height="13" rx="1" fill={l} /></>,
  Footwear: (m, d, l) => <><path d="M-26 -4V-23q7 5 14 -2L3 -13q9 3 18 4 6 2 5 5z" fill={m} /><path d="M-7 -21l5 -5M-3 -18l5 -5M1 -15l5 -5" stroke={l} strokeWidth="1.8" /><path d="M-26 -14h9v10h-9z" fill={d} /><rect x="-28" y="-5" width="56" height="5" rx="2.5" fill={l} /></>,
  Toys: (m, d, l) => <><rect x="-21" y="-9" width="42" height="9" rx="4.5" fill={d} /><rect x="-17" y="-18" width="34" height="9" rx="4.5" fill={m} /><rect x="-13" y="-27" width="26" height="9" rx="4.5" fill={l} /><rect x="-9" y="-36" width="18" height="9" rx="4.5" fill="#2f8a68" /><circle cy="-40" r="4.5" fill={d} /></>,
  Stationery: (m, d, l) => <><rect x="-20" y="-40" width="29" height="40" rx="2" fill={m} /><rect x="-20" y="-40" width="6" height="40" rx="2" fill={d} /><rect x="-9" y="-32" width="13" height="8" fill={l} /><path d="M14 0v-34l3 -6 3 6V0z" fill="#ffc933" /><path d="M15.7 -37l1.3 -3 1.3 3z" fill={d} /><rect x="14" y="-5" width="6" height="5" fill="#e98a86" /></>,
  Coffee: (m, d, l) => <><path d="M13 -21h4a6 6 0 0 1 0 13h-5" fill="none" stroke={m} strokeWidth="3.5" /><path d="M-17 -26h31v12q0 12 -12 12h-7q-12 0 -12 -12z" fill={m} /><rect x="-17" y="-26" width="31" height="4" fill={d} /><rect x="-24" y="-3" width="46" height="3" rx="1.5" fill={l} /></>,
  Furniture: (m, d, l) => <><path d="M-14 -20L-17 0M14 -20L17 0M-15 -46v26M15 -46v26" stroke={d} strokeWidth="3.5" strokeLinecap="round" /><rect x="-17" y="-48" width="34" height="19" rx="4" fill={m} /><rect x="-19" y="-24" width="38" height="7" rx="3" fill={m} /><rect x="-19" y="-24" width="38" height="2.5" rx="1.2" fill={l} /></>,
  Bags: (m, d, l) => <><path d="M-9 -26v-7a9 9 0 0 1 18 0v7" fill="none" stroke={d} strokeWidth="3" /><path d="M-19 -30h38l3 30h-44z" fill={m} /><rect x="-7" y="-19" width="14" height="9" fill={l} /></>,
  Audio: (m, d, l) => <><path d="M-18 -14v-9a18 18 0 0 1 36 0v9" fill="none" stroke={m} strokeWidth="5" /><rect x="-24" y="-21" width="12" height="21" rx="5" fill={d} /><rect x="12" y="-21" width="12" height="21" rx="5" fill={d} /><rect x="-14" y="-18" width="3" height="15" rx="1.5" fill={l} /><rect x="11" y="-18" width="3" height="15" rx="1.5" fill={l} /></>,
  Garden: (m, d, l) => <><path d="M0 -14V-34" stroke={m} strokeWidth="2.5" /><path d="M0 -20q-18 0 -19 -17 17 0 19 17z" fill={m} /><path d="M0 -24q17 -1 18 -18 -17 1 -18 18z" fill={l} /><path d="M0 -32q-8 -7 0 -17 8 10 0 17z" fill={m} /><path d="M-13 -13h26l-3 13h-20z" fill={d} /><rect x="-15" y="-17" width="30" height="5" rx="1" fill={d} /></>,
  Pets: (m, d, l) => <><circle cx="-9" cy="-15" r="5" fill="#9a6238" /><circle cx="0" cy="-17" r="5" fill="#b0743f" /><circle cx="9" cy="-15" r="5" fill="#9a6238" /><path d="M-19 -15h38l5 15h-48z" fill={m} /><rect x="-20" y="-16" width="40" height="3.5" rx="1.7" fill={d} /><path d="M-6 -7h12" stroke={l} strokeWidth="3" /><path d="M-7 -8.500v3M7 -8.500v3" stroke={l} strokeWidth="4" strokeLinecap="round" /></>,
  Fitness: (m, d, l) => <><path d="M-9 -22q-5 -20 9 -20t9 20" fill="none" stroke={d} strokeWidth="5.5" /><path d="M-10 0q-8 -5 -8 -14a18 16 0 0 1 36 0q0 9 -8 14z" fill={m} /><circle cy="-14" r="7.5" fill={l} /></>,
  Demo: (m, d, l) => <><rect x="-23" y="-28" width="46" height="28" rx="2" fill={m} /><path d="M-17 -18h34M-17 -10h20" stroke={l} strokeWidth="2" /><g transform="rotate(-13 -23 -30)"><rect x="-23" y="-37" width="46" height="8" fill={d} /><path d="M-17 -37h7l-4 8h-7zM-3 -37h7l-4 8h-7zM11 -37h7l-4 8h-7z" fill={l} /></g></>,
};

type Light = { wall: string; floor: string; behind?: ReactElement; front?: ReactElement };
const LIGHTS: Record<string, Light> = {
  'morning window': { wall: '#f3dfb8', floor: '#dcbf8d', behind: <path d="M8 22l22 -8v28l-22 8zM34 12.500l22 -8v28l-22 8zM8 54l22 -8v28l-22 8zM34 44.500l22 -8v28l-22 8z" fill="#fff8e2" /> },
  'soft studio': { wall: '#d9dcdf', floor: '#c3c8cd', behind: <path d="M62 -2h30v30z" fill="#eef0f2" /> },
  'hard noon sun': { wall: '#4fa9d8', floor: '#f0cf7c', behind: <path d="M45 118L90 100V126L52 122z" fill="#a97a2b" opacity=".55" /> },
  'golden hour': { wall: '#ee8f4a', floor: '#a8492b', behind: <circle cx="63" cy="88" r="19" fill="#ffd67a" />, front: <rect width="90" height="160" fill="#ff9a3c" opacity=".12" /> },
  'candle light': { wall: '#4a2a1f', floor: '#2f1912', behind: <><circle cx="17" cy="88" r="34" fill="#8a4a26" /><rect x="13" y="100" width="8" height="20" fill="#f3e3c3" /><path className="flame" d="M17 98q-5 -5 0 -13 5 8 0 13z" fill="#ffc14d" /></> },
  overcast: { wall: '#a9b6be', floor: '#8795a0', behind: <path d="M-5 34a14 14 0 0 1 27 -5 11 11 0 0 1 19 9 8 8 0 0 1 -2 11H2a9 9 0 0 1 -7 -15z" fill="#c4ced4" /> },
  'shop display': { wall: '#1f5f63', floor: '#163f42', behind: <><path d="M45 0L4 120h82z" fill="#3d8a8c" /><rect x="35" width="20" height="5" fill="#0e2a2c" /></> },
  'night street': { wall: '#232a45', floor: '#161b2e', behind: <><circle cx="14" cy="38" r="8" fill="#e98a3a" opacity=".8" /><circle cx="36" cy="22" r="5" fill="#d8496b" opacity=".8" /><circle cx="72" cy="46" r="10" fill="#4aa3c9" opacity=".7" /><circle cx="60" cy="18" r="4" fill="#ffd67a" /><circle cx="26" cy="66" r="4" fill="#ffd67a" opacity=".8" /></> },
  'white cyclorama': { wall: '#f7f7f5', floor: '#e9e9e6', behind: <path d="M0 96q45 14 90 0v14H0z" fill="#efefec" /> },
  'rain on glass': { wall: '#4d7f8f', floor: '#35616f', front: <path className="rain" d="M10 8v18M24 40v26M38 4v14M52 30v20M66 6v28M80 44v18M16 92v20M44 78v12M72 90v26M30 122v18M58 128v20M84 110v14" stroke="#cfe6ec" strokeWidth="1.5" strokeLinecap="round" opacity=".75" /> },
};

const HAND = <g className="hand"><rect x="17" y="-26" width="60" height="15" rx="7" fill="#c68862" /><rect x="8" y="-28" width="19" height="5" rx="2.5" fill="#c68862" /><rect x="6" y="-22" width="21" height="5" rx="2.5" fill="#b97a55" /><rect x="8" y="-16" width="19" height="5" rx="2.5" fill="#c68862" /><rect x="40" y="-29" width="40" height="21" rx="2" fill="#f4f1ea" /></g>;

export function Scene({ title, category, photo, play = false }: { title: string; category: string; photo?: string; play?: boolean }) {
  const [shot = '', name = ''] = title.split(', ');
  const light = LIGHTS[name] ?? LIGHTS['soft studio']!;
  const colours = COLOURS[category] ?? COLOURS.Demo!;
  const product = photo
    ? <svg x="-25" y="-50" width="50" height="50"><rect width="50" height="50" fill="#fff" /><image href={photo} x="2" y="2" width="46" height="46" preserveAspectRatio="xMidYMid slice" /></svg>
    : (PRODUCTS[category] ?? PRODUCTS.Demo!)(...colours);
  const shadow = <ellipse cy="1" rx="27" ry="3.5" fill="#000" opacity=".2" />;
  const at = (x: number, y: number, scale: number, content = product) => <g transform={`translate(${x} ${y}) scale(${scale})`}>{shadow}{content}</g>;

  let action: ReactElement;
  if (shot === 'Top-down') action = <><circle cx="45" cy="82" r="38" fill={light.floor} /><g className="move topdown"><g transform="translate(45 102) scale(1.05)">{product}</g></g></>;
  else if (shot === 'Macro detail') action = <g className="move macro">{at(45, 140, 2.3)}</g>;
  else if (shot === 'Shelf pan') action = <><rect y="118" width="90" height="4" fill="#000" opacity=".28" /><g className="move pan">{at(-10, 118, .8)}{at(45, 118, .8)}{at(100, 118, .8)}</g></>;
  else if (shot === 'Before and after') action = <>{at(45, 120, 1.1)}<svg className="wipe" width="45" height="160" viewBox="0 0 45 160"><g className="grey"><rect width="90" height="160" fill="#8d8d8a" />{at(45, 120, 1.1)}</g></svg><rect className="edge" x="44" width="2" height="160" fill="#fff" /></>;
  else if (shot === 'Three quick cuts') action = <>{[[45, 46, .85], [30, 74, 1.9], [62, 44, 1.2]].map(([x, y, scale], i) => (
    <svg key={i} y={i * 54} width="90" height="52" viewBox="0 0 90 52" className={`cut cut${i}`}><rect width="90" height="52" fill={i === 1 ? light.floor : light.wall} />{at(x!, y!, scale!)}</svg>))}<path d="M0 53h90M0 107h90" stroke="#fff" strokeWidth="2" /></>;
  else if (shot === 'Unboxing') action = <g transform="translate(45 122)">{shadow}<path d="M-27 -20h54v20h-54z" fill="#8f6236" /><g className="move unbox"><g transform="translate(0 -14)">{product}</g></g><path d="M-27 -18h54v18h-54z" fill="#cf9d63" /><path d="M-27 -18l-9 7M27 -18l9 7" stroke="#b98549" strokeWidth="4" /><path d="M-5 -18h10v18h-10z" fill="#e4bd8a" /></g>;
  else if (shot === 'Hand reveal') action = <g className="move reveal"><g transform="translate(40 120)">{shadow}{product}{HAND}</g></g>;
  else if (shot === 'Turntable') action = <><ellipse cx="45" cy="121" rx="33" ry="7" fill="#000" opacity=".22" /><ellipse cx="45" cy="118" rx="33" ry="7" fill="#fff" opacity=".85" /><g transform="translate(45 118)"><g className="move turn">{product}</g></g></>;
  else if (shot === 'Side dolly') action = <><path d="M0 132h90M0 140h90" stroke="#000" strokeWidth="1.5" opacity=".3" /><g className="move dolly">{at(45, 120, 1.1)}</g></>;
  else action = <g className="move push">{at(45, 120, 1.1)}</g>;

  return (
    <svg className={play ? 'scene play' : 'scene'} viewBox="0 0 90 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="90" height="160" fill={light.wall} />
      {shot !== 'Top-down' && <rect y="104" width="90" height="56" fill={light.floor} />}
      {light.behind}{action}{light.front}
    </svg>
  );
}
