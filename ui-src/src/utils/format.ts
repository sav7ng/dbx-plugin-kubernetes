import dayjs from 'dayjs';

export function formatAge(iso?: string): string {
  if (!iso) return '-';
  const d = dayjs(iso);
  if (!d.isValid()) return '-';
  const secs = Math.max(0, dayjs().diff(d, 'second'));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'Ki', 'Mi', 'Gi', 'Ti'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatCPU(milli?: number): string {
  if (!milli || milli <= 0) return '0m';
  if (milli >= 1000) return `${(milli / 1000).toFixed(2)}c`;
  return `${milli}m`;
}

export function decodeBase64Safe(raw?: string): string {
  if (!raw) return '';
  try {
    const bin = atob(raw);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return raw;
  }
}

export function shortImage(image?: string): string {
  if (!image) return '-';
  const parts = image.split('/');
  return parts[parts.length - 1] || image;
}
