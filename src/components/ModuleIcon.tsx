import {
  Activity,
  BarChart3,
  CalendarDays,
  Cpu,
  GitBranch,
  Grid3x3,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { TILE_COLOR_VARS, type ModuleTileColor } from '../utils/editorialNavigation';

export function getModuleIcon(id: string) {
  switch (id) {
    case 'results':
      return TrendingUp;
    case 'pipeline':
      return GitBranch;
    case 'strategies':
      return BarChart3;
    case 'risk-matrix':
      return Grid3x3;
    case 'calendar':
      return CalendarDays;
    case 'simulator':
      return SlidersHorizontal;
    case 'attribution':
      return Cpu;
    case 'preset':
      return Zap;
    case 'ticker':
      return Activity;
    default:
      return Sparkles;
  }
}

interface ModuleTileProps {
  id: string;
  color: ModuleTileColor;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function ModuleTile({ id, color, size = 'md', className = '' }: ModuleTileProps) {
  const Icon = getModuleIcon(id);
  const dims =
    size === 'sm'
      ? 'w-6 h-6 rounded-[6px]'
      : size === 'lg'
      ? 'w-10 h-10 rounded-[10px]'
      : 'w-7 h-7 rounded-[7px]';
  const iconDims = size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 border border-black/8 ${dims} ${className}`}
      style={{ backgroundColor: TILE_COLOR_VARS[color], color: 'var(--tile-ink)' }}
      aria-hidden="true"
    >
      <Icon className={iconDims} strokeWidth={2} />
    </span>
  );
}
