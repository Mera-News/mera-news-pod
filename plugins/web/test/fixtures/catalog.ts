// The made-up news every sample is drawn from: publications, articles and their pictures. Nothing here is real.
import type { PickLevel, PickArticle } from 'mera-news-pod/plugin-api';

export interface Publisher {
  publisherId: string | null;
  name: string;
  country: string;
  lang: string;
  host: string;
}

export const PUBLISHERS = {
  lantern: { publisherId: 'p1', name: 'The Harbour Lantern', country: 'GBR', lang: 'en', host: 'harbour-lantern.example' },
  kade: { publisherId: 'p2', name: 'Het Kadeblad', country: 'NLD', lang: 'nl', host: 'kadeblad.example' },
  quay: { publisherId: null, name: 'Quay Notes', country: 'GBR', lang: 'en', host: 'quay-notes.example' },
  marsa: { publisherId: 'p3', name: 'صحيفة المرسى', country: 'EGY', lang: 'ar', host: 'marsa.example' },
  tide: { publisherId: 'p4', name: 'Die Gezeitenpost', country: 'DEU', lang: 'de', host: 'gezeitenpost.example' },
  clairon: { publisherId: 'p5', name: 'Le Clairon des Marées', country: 'FRA', lang: 'fr', host: 'clairon-marees.example' },
  faro: { publisherId: 'p6', name: 'El Faro de la Ribera', country: 'ESP', lang: 'es', host: 'faro-ribera.example' },
  farol: { publisherId: 'p7', name: 'Gazeta do Farol Azul', country: 'PRT', lang: 'pt', host: 'farol-azul.example' },
  shio: { publisherId: 'p8', name: '潮灯新聞', country: 'JPN', lang: 'ja', host: 'shiotomo.example' },
} satisfies Record<string, Publisher>;

export const COUNTRIES: { alpha2: string; alpha3: string; name: string; flag: string }[] = [
  { alpha2: 'NL', alpha3: 'NLD', name: 'Netherlands', flag: '🇳🇱' },
  { alpha2: 'GB', alpha3: 'GBR', name: 'United Kingdom', flag: '🇬🇧' },
  { alpha2: 'DE', alpha3: 'DEU', name: 'Germany', flag: '🇩🇪' },
  { alpha2: 'FR', alpha3: 'FRA', name: 'France', flag: '🇫🇷' },
  { alpha2: 'ES', alpha3: 'ESP', name: 'Spain', flag: '🇪🇸' },
  { alpha2: 'PT', alpha3: 'PRT', name: 'Portugal', flag: '🇵🇹' },
  { alpha2: 'EG', alpha3: 'EGY', name: 'Egypt', flag: '🇪🇬' },
  { alpha2: 'JP', alpha3: 'JPN', name: 'Japan', flag: '🇯🇵' },
];

export interface Story {
  id: string;
  pub: keyof typeof PUBLISHERS;
  title: string;
  /** The English headline of an article in another language. */
  en?: string;
  /** Articles of one topic are each other's related coverage. */
  topic: string;
  place: string | null;
  /** Which picture, null for none. */
  pic: number | null;
  minutesAgo: number;
  /** Set on what Mera News found for the reader: the fact it matched. */
  fact?: 'f1' | 'f2' | 'f3';
  /** Null: fetched, and Mera has not read it. */
  level?: PickLevel | null;
  why?: string;
  noteState?: PickArticle['note']['state'];
}

type Row = [keyof typeof PUBLISHERS, string, string | null, string, string | null, number | null, Partial<Story>?];

const pick = (fact: Story['fact'], level: PickLevel | null, why?: string, more: Partial<Story> = {}): Partial<Story> => ({ fact, level, why, ...more });

// In Feed order: the picks, then what Mera has not read, then the rest of the news.
const ROWS: Row[] = [
  ['lantern', 'Storm warning for Amsterdam: ferries and parts of the ring road may close tonight', null, 'weather', 'Amsterdam', 0, pick('f1', 'emergency', 'You live in Amsterdam, and the storm reaches it this evening.')],
  ['kade', 'Fietsbrug over de haven gaat eindelijk open', 'Bicycle bridge across the harbour finally opens', 'bridge', 'Amsterdam', 1, pick('f1', 'high', 'You live in Amsterdam, and this is a new way over the water there.')],
  ['quay', 'Bakery on Elm Quay wins the city bread prize for the second year', null, 'food', 'Amsterdam', null, pick('f1', 'high', 'You live in Amsterdam, and this bakery is in the old harbour district.')],
  ['marsa', 'افتتاح جسر الدراجات فوق الميناء', 'Harbour bicycle bridge opens to its first riders', 'bridge', 'Amsterdam', 2, pick('f2', 'medium', 'A report from abroad on the bridge on your route.')],
  ['farol', 'Lisboa alarga o horário dos elétricos nas noites de primavera', 'Lisbon runs its trams later on spring evenings', 'transit', 'Lisbon', 3, pick('f3', 'medium', undefined, { noteState: 'writing' })],
  ['lantern', 'East side library stays open until ten on weekdays', null, 'culture', 'Amsterdam', 4, pick('f1', 'low', 'A library near you changes its hours.')],
  ['kade', 'Wachtlijst voor volkstuinen loopt op tot vier jaar', 'Waiting list for allotments grows to four years', 'nature', 'Amsterdam', 2, pick('f1', 'low', undefined, { noteState: 'failed' })],
  ['kade', 'Pont over het IJ vaart volgende week alleen in de spits', 'Ferry over the IJ runs at rush hour only next week', 'ferry', 'Amsterdam', 0, pick('f1', 'high', 'You live in Amsterdam, and this ferry changes next week.')],
  ['lantern', 'New cycle lanes on the ring road get their first coat of red', null, 'cycling', 'Amsterdam', 1, pick('f2', 'medium', 'You cycle to work, and these lanes are being laid now.')],
  ['tide', 'Pendler steigen häufiger aufs Rad, zeigt eine neue Zählung', 'More commuters are switching to bikes, a new count shows', 'cycling', null, null, pick('f2', 'medium', 'A count of people who travel the way you do.')],
  ['clairon', 'Les trains de nuit reviennent entre Paris et Amsterdam au printemps', 'Night trains between Paris and Amsterdam return in spring', 'transit', 'Amsterdam', 3, pick('f1', 'medium', 'A new night train ends in the city you live in.')],
  ['faro', 'Lisboa abre de noche sus miradores durante las fiestas de primavera', 'Lisbon opens its viewpoints at night for the spring festival', 'culture', 'Lisbon', 4, pick('f3', 'medium', 'You go to Lisbon in spring, and this is on while you are there.')],
  ['quay', 'Volunteers fix 300 bikes at the Saturday repair table', null, 'cycling', 'Amsterdam', null, pick('f2', 'low', 'Free bike repairs close to your route.')],
  ['lantern', 'Housing plan for the old docks promises a third of the new flats to people who already live in the district, but the residents who would qualify say the waiting rules still leave most of them out', null, 'housing', 'Amsterdam', 2, pick('f1', 'low', 'It is about homes in the city you live in.')],
  ['kade', 'Zwemmen in de stadshaven mag deze zomer op twee nieuwe plekken', 'Two new places to swim in the city harbour this summer', 'water', 'Amsterdam', 0, pick('f1', 'low', 'Both places are in Amsterdam, where you live.')],
  ['shio', '盗難を防ぐ新しい駐輪場がオープン', 'New bike park opens to cut thefts', 'cycling', null, 1, pick('f2', 'low', 'An idea for keeping a commuter bike safe.')],

  ['lantern', 'City plants 400 trees along the school routes', null, 'nature', 'Amsterdam', 2, pick('f1', null)],
  ['clairon', 'Marché du samedi : les producteurs vendent en direct dès avril', 'Saturday market lets growers sell direct from April', 'food', 'Amsterdam', null, pick('f1', null)],
  ['quay', 'Schools try a weekly soup day to cut food waste', null, 'school', null, null, pick('f1', null)],
  ['lantern', 'Rain barrel subsidy runs out in nine days', null, 'water', 'Amsterdam', null, pick('f1', null)],
  ['kade', 'Buurtbewoners redden zwanennest bij de sluis', 'Neighbours save a swan nest at the lock', 'nature', 'Amsterdam', 4, pick('f1', null)],
  ['tide', 'Die Stadt testet leisere Straßenbeläge vor Schulen', 'City tests quieter road surfaces outside schools', 'school', null, null, pick('f2', null)],

  ['lantern', 'Harbour bridge opens to cyclists after two years of work', null, 'bridge', 'Amsterdam', 0],
  ['lantern', 'Bridge builders say the last steel section went in a week early', null, 'bridge', 'Amsterdam', 3],
  ['kade', 'Wat de nieuwe brug betekent voor de pont', 'What the new bridge means for the ferry', 'bridge', 'Amsterdam', null],
  ['lantern', 'Ferry crews vote on a new offer after three days of strikes', null, 'ferry', null, 1],
  ['quay', 'Ferry strike leaves island pupils learning from home', null, 'ferry', null, null],
  ['faro', 'Huelga de transbordadores: el puerto pone autobuses', 'Ferry strike: the port lays on buses', 'ferry', null, 3],
  ['lantern', 'Cargo bikes are now the most claimed for theft, insurer says', null, 'cycling', null, null],
  ['lantern', 'Tram line 5 takes a detour while the old rails come up', null, 'transit', 'Amsterdam', 4],
  ['quay', 'Bus fares stay frozen for another year', null, 'transit', null, null],
  ['lantern', 'Rent rules: what changes for lodgers in January', null, 'housing', null, null],
  ['marsa', 'ارتفاع الإيجارات قرب الميناء', 'Rents rise near the harbour', 'housing', null, 2],
  ['tide', 'Sturmflut: Die neue Schutzwand besteht ihren ersten Test', 'Storm surge: the new flood wall passes its first test', 'weather', null, 0],
  ['lantern', 'Cello rehearsals open to everyone on Sunday mornings', null, 'culture', null, 4],
  ['shio', '美術館の夜間無料開放を延長', 'Museum extends its free evenings', 'culture', null, 1],
  ['quay', 'Fish stalls move to the north quay for the winter', null, 'food', 'Amsterdam', null],
  ['lantern', 'Village co-op switches on its own solar roof', null, 'energy', null, 3],
  ['lantern', 'Walk-in clinic now opens on Saturdays', null, 'health', null, null],
  ['kade', 'Bijentelling vindt twee keer zoveel soorten op de dijk', 'Bee count finds twice as many species on the dyke', 'nature', null, 2],
  ['shio', '学校の屋上菜園の野菜が給食に', 'School rooftop garden now supplies lunches', 'school', null, null],
  ['quay', 'Fibre reaches the last three villages on the peninsula', null, 'energy', null, null],
  ['lantern', 'Junior rowing club has more members than boats', null, 'water', null, 0],
];

/** The ids are `a1`, `a2`, ... in the order above. */
export const STORIES: Story[] = ROWS.map(([pub, title, en, topic, place, pic, more], i) => ({ id: `a${i + 1}`, pub, title, ...(en && { en }), topic, place, pic, minutesAgo: 12 + i * 37, ...more }));

/** Copies of one event: the other reports of a card. */
export const COPIES: Record<string, string[]> = { a2: ['a4', 'a23'], a8: ['a26'] };

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">${body}</svg>`;
/** Flat, quiet drawings in place of publishers' photos. */
export const PICTURES: string[] = [
  svg('<rect width="640" height="360" fill="#aeb6bd"/><rect y="230" width="640" height="130" fill="#56636d"/><path d="M0 230Q320 60 640 230" fill="none" stroke="#2f363c" stroke-width="14"/><path d="M160 155v75M320 120v110M480 155v75" stroke="#2f363c" stroke-width="8"/>'),
  svg('<rect width="640" height="360" fill="#c9c4ba"/><path d="M40 360V170h90v190zM150 360V110h80v250zM250 360V200h120v160zM390 360V80h70v280zM480 360V160h120v200z" fill="#6d675e"/><circle cx="560" cy="70" r="32" fill="#efece5"/>'),
  svg('<rect width="640" height="360" fill="#b9c1b4"/><path d="M0 250Q160 140 320 250T640 230V360H0z" fill="#7d8a75"/><path d="M0 310Q200 230 400 310T640 290V360H0z" fill="#515d4c"/>'),
  svg('<rect width="640" height="360" fill="#b7b3bd"/><rect x="90" y="110" width="460" height="170" rx="34" fill="#4f4a58"/><path d="M130 145h90v60h-90zM240 145h90v60h-90zM350 145h90v60h-90z" fill="#e4e2e8"/><circle cx="180" cy="290" r="26" fill="#2c2933"/><circle cx="460" cy="290" r="26" fill="#2c2933"/><path d="M0 318h640" stroke="#2c2933" stroke-width="6"/>'),
  svg('<rect width="640" height="360" fill="#c6bcb4"/><circle cx="220" cy="250" r="78" fill="none" stroke="#554a43" stroke-width="14"/><circle cx="430" cy="250" r="78" fill="none" stroke="#554a43" stroke-width="14"/><path d="M220 250l80-110h90l40 110M300 140l30 110h-110M290 120h40M380 110l10 30" fill="none" stroke="#554a43" stroke-width="12"/>'),
];
