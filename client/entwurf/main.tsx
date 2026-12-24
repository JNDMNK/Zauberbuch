import { useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Hammer, ImagePlus } from 'lucide-react';
import '../src/index.css';
import { MapBuilder, Swatch } from '../src/components/maps/builder/MapBuilder';
import { FLOORS, emptyPlan, samplePlans, type Floor, type MapPlan } from '../src/components/maps/builder/plan';
import { renderPlan } from '../src/components/maps/builder/paint';

/** Entwurf zum Ansehen: „Neue Karte“ mit der Wahl zwischen Bild und Selbstbauen, danach der Editor. Nicht Teil der App. */
const KEY = 'zauberbuch.entwurf.karte';
type Saved = { name: string; plan: MapPlan };
const load = (): Saved | null => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return s?.plan?.v === 1 ? s : null;
  } catch {
    return null;
  }
};
const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => {
  const t = document.documentElement.dataset.theme;
  document.documentElement.classList.toggle('dark', t ? t === 'dark' : dark.matches);
};
theme();
dark.addEventListener('change', theme);
new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] });

const SIZES = [[16, 12, 'Klein'], [24, 17, 'Mittel'], [36, 26, 'Groß']] as const;
const tavern = samplePlans.tavern();
const crypt = samplePlans.crypt();

function App() {
  const [saved, setSaved] = useState(load);
  const [edit, setEdit] = useState<Saved | null>(null);
  const [way, setWay] = useState<'image' | 'build'>('build');
  const [name, setName] = useState('');
  const [size, setSize] = useState(1);
  const [ground, setGround] = useState<Floor>('.');
  const store = useCallback((plan: MapPlan) => {
    if (!edit) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ name: edit.name, plan }));
    } catch {
      /* ohne Speicher geht der Entwurf trotzdem */
    }
  }, [edit]);
  if (edit) return <MapBuilder initial={edit.plan} name={edit.name} onChange={store} onClose={() => (setSaved(load()), setEdit(null))} />;
  const start = (n: string, plan: MapPlan) => setEdit({ name: n, plan });
  const preview = (p: MapPlan) => (c: HTMLCanvasElement) => (renderPlan(p, c.width / p.cols, c), (c.style.width = '100%'), (c.style.height = 'auto'));
  const card = (on: boolean) => `flex min-h-[5.5rem] flex-1 basis-56 items-center gap-3 rounded-xl border-2 p-4 text-left ${on ? 'border-parchment-800 bg-parchment-200 dark:border-parchment-300 dark:bg-night-700' : 'border-parchment-400/60 hover:bg-parchment-200/60 dark:border-night-700 dark:hover:bg-night-700'}`;
  return (
    <main className="safe-frame mx-auto max-w-3xl">
      <div className="space-y-5 px-4 py-6">
        <h1 className="font-display text-2xl font-bold">Neue Karte</h1>
        <div role="radiogroup" aria-label="Art der Karte" className="flex flex-wrap gap-3">
          <button type="button" role="radio" aria-checked={way === 'image'} className={card(way === 'image')} onClick={() => setWay('image')}>
            <ImagePlus className="h-8 w-8 shrink-0" />
            <span><b className="block font-display">Bild hochladen</b>Fertige Karte als Bild, wie bisher</span>
          </button>
          <button type="button" role="radio" aria-checked={way === 'build'} className={card(way === 'build')} onClick={() => setWay('build')}>
            <Hammer className="h-8 w-8 shrink-0" />
            <span><b className="block font-display">Selbst bauen</b>Räume, Mauern, Türen und Objekte setzen</span>
          </button>
        </div>
        {way === 'image' ? (
          <p className="parchment p-5">Hier öffnet sich in der App die Bildauswahl. Am Hochladen ändert sich nichts, deshalb ist es in diesem Entwurf nicht eingebaut.</p>
        ) : (
          <>
            <form className="parchment space-y-4 p-4" onSubmit={(e) => (e.preventDefault(), start(name.trim() || 'Neue Karte', emptyPlan(SIZES[size][0], SIZES[size][1], ground)))}>
              <label className="block" htmlFor="map-name">
                <span className="label">Name</span>
                <input id="map-name" className="input" value={name} maxLength={100} placeholder="z. B. Keller der Mühle" onChange={(e) => setName(e.target.value)} />
              </label>
              <div>
                <span className="label" id="size-l">Größe</span>
                <div role="radiogroup" aria-labelledby="size-l" className="flex flex-wrap gap-1.5">
                  {SIZES.map(([w, h, l], n) => (
                    <button key={l} type="button" role="radio" aria-checked={size === n} className={`${size === n ? 'chip-on' : 'chip-off'} min-h-11`} onClick={() => setSize(n)}>
                      {l}, {w} × {h} Felder
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="label" id="ground-l">Untergrund</span>
                <div role="radiogroup" aria-labelledby="ground-l" className="flex flex-wrap gap-1.5">
                  {(['.', 'g', 'e', 'a', 'n', 's'] as Floor[]).map((f) => (
                    <button key={f} type="button" role="radio" aria-checked={ground === f} className={`${ground === f ? 'chip-on' : 'chip-off'} min-h-11`} onClick={() => setGround(f)}>
                      {f === '.' ? 'Fels (für Dungeons)' : FLOORS[f].name}
                    </button>
                  ))}
                </div>
              </div>
              <button type="submit" className="btn-primary min-h-11 w-full">Leere Karte bauen</button>
            </form>
            <section className="space-y-2">
              <h2 className="font-display text-lg font-bold">{saved ? 'Weiterbauen oder ein Beispiel öffnen' : 'Oder ein Beispiel öffnen'}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[...(saved ? [[`Zuletzt: ${saved.name}`, saved.name, saved.plan] as const] : []), ['Taverne mit Küche und Zimmer', 'Taverne', tavern] as const, ['Gruft mit Geheimkammer', 'Gruft', crypt] as const].map(([l, n, p]) => (
                  <button key={l} type="button" className="parchment overflow-hidden text-left hover:shadow-cardhover" onClick={() => start(n, p)}>
                    <Swatch w={360} h={255} draw={preview(p)} />
                    <span className="block p-3 font-semibold">{l}</span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
