/** Kleines rundes Bild eines Charakters, Monsters oder NPCs (Kampfliste, Karte); der Name steht immer daneben */
export function Face({ src, className = 'h-8 w-8' }: { src: string; className?: string }) {
  return <img src={src} alt="" loading="lazy" draggable={false} className={`shrink-0 rounded-full object-cover ring-1 ring-black/20 dark:ring-white/25 ${className}`} data-testid="face" />;
}
