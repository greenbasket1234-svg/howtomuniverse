import { useId, type CSSProperties, type ReactNode } from 'react';
import { getPlatformColor } from '../utils/platformColors';

/**
 * 매체(Meta·구글·네이버·카카오·당근·틱톡 등)를 파비콘 모양의 작은 로고로 보여줍니다.
 * 표·배지·필터·연동 목록 어디서든 이 컴포넌트를 쓰면 같은 매체는 항상 같은 로고로 보입니다.
 * 이름은 한글(메타, 구글 검색), 영문(Meta, Google), 내부 키(meta, google_sa, kakao_keyword, danggeun) 모두 받습니다.
 * 모르는 매체는 기존처럼 색 점으로 보여줍니다.
 */
export type MediaKey = 'meta' | 'google' | 'naver' | 'kakao' | 'daangn' | 'tiktok' | 'youtube' | 'instagram' | 'blog';

export function resolveMediaKey(name?: string | null): MediaKey | null {
  const s = (name || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  if (s.includes('instagram') || s.includes('인스타')) return 'instagram';
  if (s.includes('youtube') || s.includes('유튜브')) return 'youtube';
  if (s.includes('blog') || s.includes('블로그')) return 'blog';
  if (s.includes('meta') || s.includes('facebook') || s.includes('메타') || s.includes('페이스북') || s === 'fb') return 'meta';
  if (s.includes('google') || s.includes('구글')) return 'google';
  if (s.includes('naver') || s.includes('네이버') || s === 'gfa' || s.includes('스마트스토어')) return 'naver';
  if (s.includes('kakao') || s.includes('카카오')) return 'kakao';
  if (s.includes('daangn') || s.includes('karrot') || s.includes('당근')) return 'daangn';
  if (s.includes('tiktok') || s.includes('틱톡')) return 'tiktok';
  return null;
}

const LABEL: Record<MediaKey, string> = {
  meta: 'Meta', google: 'Google', naver: '네이버', kakao: '카카오', daangn: '당근',
  tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', blog: '네이버 블로그',
};

/** 흰 바탕 위에 그리는 로고(테두리를 얇게 둘러 파비콘처럼 보이게 합니다). */
const LIGHT_TILE = new Set<MediaKey>(['meta', 'google', 'daangn', 'youtube']);

function Glyph({ k, gradId }: { k: MediaKey; gradId: string }): ReactNode {
  switch (k) {
    case 'meta':
      return <path d="M3.6 12c0-3 1.6-5 3.6-5 3.6 0 5.2 10 8.8 10 2 0 3.6-2 3.6-5s-1.6-5-3.6-5c-3.6 0-5.2 10-8.8 10-2 0-3.6-2-3.6-5z" fill="none" stroke="#0866FF" strokeWidth="2.4" strokeLinejoin="round" />;
    case 'google':
      return (
        <g transform="translate(4 4) scale(0.3333)">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </g>
      );
    case 'naver':
      return <><rect width="24" height="24" fill="#03C75A" /><path d="M7 6.5h3.5l3.1 4.6V6.5H17v11h-3.5l-3.1-4.6v4.6H7z" fill="#fff" /></>;
    case 'kakao':
      return <><rect width="24" height="24" fill="#FEE500" /><ellipse cx="12" cy="11.2" rx="6.6" ry="5.1" fill="#3C1E1E" /><path d="M8.6 14.6l-1.1 3.3 3.4-2.3z" fill="#3C1E1E" /></>;
    case 'daangn':
      return (
        <>
          <path d="M12 9.2c3.2 0 5.7 2.4 5.7 5.5 0 3.4-3.4 6.2-5.7 7.5-2.3-1.3-5.7-4.1-5.7-7.5 0-3.1 2.5-5.5 5.7-5.5z" fill="#FF6F0F" />
          <circle cx="12" cy="14.6" r="2" fill="#fff" />
          <path d="M12 9.1c-.5-2.3-2.3-3.8-4.4-3.7.5 2.1 2.2 3.5 4.4 3.7zm0 0c.5-2.3 2.3-3.8 4.4-3.7-.5 2.1-2.2 3.5-4.4 3.7z" fill="#00A05B" />
        </>
      );
    case 'tiktok': {
      const note = 'M12.6 5h2.4c.2 1.7 1.3 2.9 3 3.1v2.4c-1.1 0-2.2-.3-3-.9v4.8a4.1 4.1 0 1 1-4.1-4.1v2.4a1.7 1.7 0 1 0 1.7 1.7z';
      return <><rect width="24" height="24" fill="#111" /><path d={note} fill="#25F4EE" transform="translate(-.7 -.5)" /><path d={note} fill="#FE2C55" transform="translate(.7 .5)" /><path d={note} fill="#fff" /></>;
    }
    case 'youtube':
      return <><rect x="2.5" y="6" width="19" height="12" rx="3.4" fill="#FF0000" /><path d="M10.2 9.1v5.8l5-2.9z" fill="#fff" /></>;
    case 'instagram':
      return (
        <>
          <defs>
            <linearGradient id={gradId} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#FEDA75" /><stop offset=".35" stopColor="#FA7E1E" /><stop offset=".6" stopColor="#D62976" /><stop offset="1" stopColor="#4F5BD5" />
            </linearGradient>
          </defs>
          <rect width="24" height="24" fill={`url(#${gradId})`} />
          <rect x="6" y="6" width="12" height="12" rx="3.6" fill="none" stroke="#fff" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="2.9" fill="none" stroke="#fff" strokeWidth="1.8" />
          <circle cx="15.6" cy="8.4" r="1" fill="#fff" />
        </>
      );
    case 'blog':
      return <><rect width="24" height="24" fill="#03C75A" /><rect x="7.4" y="5.5" width="2.3" height="12.6" rx="1" fill="#fff" /><circle cx="12.6" cy="14.2" r="3.1" fill="none" stroke="#fff" strokeWidth="2.2" /></>;
  }
}

type MediaLogoProps = {
  /** 매체 이름이나 키 (예: '메타', 'Meta', 'google_sa', 'kakao_keyword') */
  name?: string | null;
  size?: number;
  /** 로고를 모르는 매체일 때 점에 쓸 색 (없으면 매체 색 표를 씁니다) */
  fallbackColor?: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
};

export function MediaLogo({ name, size = 16, fallbackColor, title, className, style }: MediaLogoProps) {
  const gradId = `hx-ig-${useId().replace(/:/g, '')}`;
  const key = resolveMediaKey(name);
  const label = title ?? (key ? LABEL[key] : name ?? '');
  if (!key) {
    const dot = Math.max(6, Math.round(size * 0.5));
    return (
      <span className={className} title={label} aria-hidden style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, flex: 'none', verticalAlign: 'middle', ...style }}>
        <span style={{ width: dot, height: dot, borderRadius: '50%', background: fallbackColor || getPlatformColor(name || '기타') }} />
      </span>
    );
  }
  const light = LIGHT_TILE.has(key);
  return (
    <span
      className={['hx-media-logo', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={label}
      title={label}
      style={{
        display: 'inline-flex', width: size, height: size, flex: 'none', verticalAlign: 'middle',
        borderRadius: Math.max(3, Math.round(size * 0.24)), overflow: 'hidden',
        background: light ? '#fff' : undefined,
        boxShadow: light ? 'inset 0 0 0 1px rgba(15,23,42,.12)' : undefined,
        ...style,
      }}
    >
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable="false" style={{ display: 'block' }}>
        <Glyph k={key} gradId={gradId} />
      </svg>
    </span>
  );
}

/** 로고 + 매체 이름을 한 줄로 보여줍니다. 표의 매체 칸에 그대로 쓰면 됩니다. */
export function MediaName({ name, label, size = 16, gap = 7, fallbackColor, style }: { name: string; label?: ReactNode; size?: number; gap?: number; fallbackColor?: string; style?: CSSProperties }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap, whiteSpace: 'nowrap', verticalAlign: 'middle', ...style }}>
      <MediaLogo name={name} size={size} fallbackColor={fallbackColor} />
      <span>{label ?? name}</span>
    </span>
  );
}
