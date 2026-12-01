import { ArrowDownToLine, Ban, Bed, Biohazard, Brain, EarOff, EyeOff, Ghost, Hand, Heart, Hourglass, Link, Snowflake, Sparkles, Zap, ZapOff } from 'lucide-react';
import type { Condition } from '@zauberbuch/shared';

/** Symbol je Zustand (für Figuren auf der Karte) */
export const CONDITION_ICONS: Record<Condition, typeof EyeOff> = {
  blinded: EyeOff,
  charmed: Heart,
  deafened: EarOff,
  frightened: Ghost,
  grappled: Hand,
  incapacitated: Ban,
  invisible: Sparkles,
  paralyzed: ZapOff,
  petrified: Snowflake,
  poisoned: Biohazard,
  prone: ArrowDownToLine,
  restrained: Link,
  stunned: Zap,
  unconscious: Bed,
  exhaustion: Hourglass,
  concentrating: Brain,
};
