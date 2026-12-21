const TONE_CLASSES = [
  'bg-teal-50 text-teal-800 border-teal-200',
  'bg-slate-100 text-slate-700 border-slate-200',
  'bg-sky-50 text-sky-800 border-sky-200',
  'bg-amber-50 text-amber-800 border-amber-200',
  'bg-indigo-50 text-indigo-800 border-indigo-200',
  'bg-rose-50 text-rose-800 border-rose-200',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getToneIndex(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % TONE_CLASSES.length;
  }
  return Math.abs(hash) % TONE_CLASSES.length;
}

interface AvatarCircleProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function AvatarCircle({ name, size = 'md' }: AvatarCircleProps) {
  const sizeClass =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
        ? 'w-12 h-12 text-base'
        : 'w-9 h-9 text-xs';
  const tone = TONE_CLASSES[getToneIndex(name)];

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-semibold ${sizeClass} ${tone}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </span>
  );
}
