import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../hooks/useApi';
import '../styles/campaigns.css';

/** 소재 썸네일·크게 보기에 필요한 값만 추린 모양 (/campaigns/ads 응답과 같음) */
export type AdPreviewItem = { adId: string; adName: string; thumbnailUrl: string | null; mediaType: string | null; videoUrl: string | null; title: string; body: string; cta: string };

const isVideo = (ad: AdPreviewItem) => /video/i.test(ad.mediaType || '') || !!ad.videoUrl;

// 동기화 때 받아 둔 Meta 이미지 주소는 시간이 지나면 만료됩니다. 이미지가 깨졌을 때만 새 주소를 한 번 물어보고 기억해 둡니다.
const freshUrls = new Map<string, Promise<string | null>>();
function freshImageUrl(adId: string) {
  let p = freshUrls.get(adId);
  if (!p) {
    p = apiFetch<{ imageUrl: string | null }>(`/creative-thumb-url?adId=${encodeURIComponent(adId)}`).then(r => r?.imageUrl || null).catch(() => null);
    freshUrls.set(adId, p);
  }
  return p;
}

function AdImage({ ad, channel, className, fallback, lazy }: { ad: AdPreviewItem; channel: string; className: string; fallback: ReactNode; lazy?: boolean }) {
  const [src, setSrc] = useState(ad.thumbnailUrl);
  const [retried, setRetried] = useState(false);
  useEffect(() => { setSrc(ad.thumbnailUrl); setRetried(false); }, [ad.adId, ad.thumbnailUrl]);
  const failed = () => {
    setSrc(null);
    if (retried || channel !== 'meta') return;
    setRetried(true);
    void freshImageUrl(ad.adId).then(url => { if (url) setSrc(url); });
  };
  if (!src) return <>{fallback}</>;
  return <img className={className} src={src} alt="" loading={lazy ? 'lazy' : undefined} onError={failed} />;
}

export function AdThumb({ ad, channel }: { ad: AdPreviewItem; channel: string }) {
  return <AdImage ad={ad} channel={channel} className="cm-ad-thumb" lazy fallback={<span className="cm-ad-thumb cm-ad-thumb-empty">{isVideo(ad) ? '영상' : ad.mediaType === 'text' ? '글 광고' : '없음'}</span>} />;
}

/** 소재 이미지·영상과 문구를 크게 보는 창. kpis는 화면마다 보여 줄 성과 칸입니다. */
export function AdPreviewModal({ ad, channel, kpis, onClose }: { ad: AdPreviewItem; channel: string; kpis: { label: string; value: string }[]; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [videoFailed, setVideoFailed] = useState(false);
  return <div className="cm-ad-modal-backdrop" role="dialog" aria-modal="true" aria-label={ad.adName} onClick={onClose}>
    <div className="cm-ad-modal" onClick={e => e.stopPropagation()}>
      <div className="cm-ad-modal-head"><b>{ad.adName}</b><button type="button" className="icon-btn" onClick={onClose} title="닫기"><X size={16} /></button></div>
      {ad.videoUrl && !videoFailed
        ? <video className="cm-ad-modal-media" src={ad.videoUrl} poster={ad.thumbnailUrl || undefined} controls onError={() => setVideoFailed(true)} />
        : <AdImage ad={ad} channel={channel} className="cm-ad-modal-media" fallback={<div className="cm-ad-modal-media cm-ad-thumb-empty">미리보기 이미지가 없습니다</div>} />}
      {ad.title && <div className="cm-ad-modal-title">{ad.title}</div>}
      {ad.body && <div className="cm-ad-modal-body">{ad.body}</div>}
      {ad.cta && <div className="cm-muted">버튼: {ad.cta}</div>}
      <div className="detail-kpi-grid">{kpis.map(k => <div key={k.label}><span>{k.label}</span><b>{k.value}</b></div>)}</div>
    </div>
  </div>;
}
