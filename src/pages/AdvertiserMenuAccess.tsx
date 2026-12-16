import { useEffect, useMemo, useState } from 'react';
import { ADVERTISER_MENU_CATALOG, defaultAdvertiserMenuKeys, readMenuKeys, type AdvertiserMenuItem } from '../data/advertiserMenu';
import { subscriptionApi, type AdvertiserSubscriptionRow } from '../utils/subscriptionApi';

const TIER_LABEL: Record<number, string> = { 0: '미설정', 1: 'VIEW', 2: 'INSIGHT', 3: 'CONTENT PRO' };

/** 서버(portalTierFromPlanName)와 같은 규칙으로 상품명에서 구독 등급을 읽습니다. */
export function tierFromPlanName(planName: string | null | undefined): number {
  const upper = (planName || '').toUpperCase();
  if (upper.includes('CONTENT PRO')) return 3;
  if (upper.includes('INSIGHT')) return 2;
  if (upper.includes('VIEW')) return 1;
  return 0;
}

/**
 * 계약·구독 화면의 "광고주에게 보여줄 메뉴" 카드입니다.
 * 체크한 메뉴만 그 광고주 계정의 좌측 메뉴에 보입니다(entitlements.menuKeys에 저장).
 * 한 번도 저장하지 않았으면 구독 등급별 기본 메뉴를 씁니다.
 */
/** 체크와 상관없이 광고주 계정에 항상 보이는 메뉴(유료 메뉴, 광고 캘린더). 메타 잠재고객은 직원이 직접 열 수 있어 체크로 둡니다. */
function fixedItem(item: AdvertiserMenuItem): boolean {
  return Boolean(item.paid || (item.always && !item.optIn));
}
function fixedItemTitle(item: AdvertiserMenuItem): string | undefined {
  if (item.paid) return "유료 메뉴는 항상 보이고, 구독에 '자동화 사용'이 꺼져 있으면 잠겨서 안내가 떠요.";
  if (item.always && !item.optIn) return '광고주 계정에 항상 보이는 메뉴예요.';
  return undefined;
}

export function AdvertiserMenuAccessCard({ advertiserId, subscription, onSaved, hideOptIn = false }: {
  advertiserId: string;
  subscription: AdvertiserSubscriptionRow;
  onSaved: () => void;
  /** 직접 켜는 메뉴(메타 잠재고객 등)를 이 카드에서 빼고 보여줍니다. 계약·구독 화면은 '데이터·개인정보'에서 따로 켭니다. 저장할 때 그 값은 그대로 둡니다. */
  hideOptIn?: boolean;
}) {
  const tier = tierFromPlanName(subscription.plan_name);
  const saved = readMenuKeys(subscription.entitlements);
  const tierDefaults = useMemo(() => defaultAdvertiserMenuKeys(tier), [tier]);
  const [draft, setDraft] = useState<string[]>(saved ?? tierDefaults);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setDraft(readMenuKeys(subscription.entitlements) ?? defaultAdvertiserMenuKeys(tierFromPlanName(subscription.plan_name)));
    setMessage('');
  }, [advertiserId, subscription]);

  const selected = new Set(draft);
  const savedSet = saved ?? tierDefaults;
  const dirty = draft.length !== savedSet.length || draft.some(key => !savedSet.includes(key));

  const toggle = (key: string, on: boolean) => {
    setDraft(prev => on ? [...new Set([...prev, key])] : prev.filter(k => k !== key));
  };
  const toggleGroup = (keys: string[], on: boolean) => {
    setDraft(prev => on ? [...new Set([...prev, ...keys])] : prev.filter(k => !keys.includes(k)));
  };

  const save = async () => {
    setSaving(true); setMessage('');
    try {
      await subscriptionApi.patchSubscription(advertiserId, { entitlements: { menuKeys: draft } });
      setMessage('저장했습니다. 광고주가 화면을 새로 열면 바로 반영됩니다.');
      onSaved();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '저장에 실패했습니다.');
    } finally { setSaving(false); }
  };
  const resetToTier = async () => {
    setSaving(true); setMessage('');
    try {
      await subscriptionApi.patchSubscription(advertiserId, { entitlements: { menuKeys: null } });
      setMessage(`구독 등급(${TIER_LABEL[tier]}) 기본 메뉴로 되돌렸습니다.`);
      onSaved();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '되돌리기에 실패했습니다.');
    } finally { setSaving(false); }
  };

  return (
    <section className="card pro26-section hx-menu-access">
      <div className="hx-menu-access-head">
        <div>
          <h3>광고주에게 보여줄 메뉴</h3>
          <p className="pro26-muted">
            체크한 메뉴만 이 광고주 계정의 좌측 메뉴에 보입니다.{' '}
            {saved ? '직접 고른 메뉴를 쓰는 중입니다.' : `아직 고르지 않아 구독 등급(${TIER_LABEL[tier]}) 기본 메뉴를 쓰는 중입니다.`}
          </p>
        </div>
        <div className="hx-menu-access-actions">
          {saved && <button type="button" className="btn" disabled={saving} onClick={resetToTier}>등급 기본값으로</button>}
          <button type="button" className="btn primary" disabled={saving || !dirty} onClick={save}>{saving ? '저장 중...' : '메뉴 저장'}</button>
        </div>
      </div>

      <div className="hx-menu-access-grid">
        {ADVERTISER_MENU_CATALOG.map(fullGroup => ({ ...fullGroup, items: hideOptIn ? fullGroup.items.filter(item => !item.optIn) : fullGroup.items })).map(group => {
          // 유료 메뉴와 광고 캘린더는 체크와 상관없이 항상 보이므로(유료는 플랜이 없으면 잠김) 묶음 체크에서 뺍니다.
          const keys = group.items.filter(item => !fixedItem(item)).map(item => item.key);
          if (!keys.length) {
            return (
              <fieldset key={group.key} className="hx-menu-access-group">
                <legend><label><span>{group.label}</span></label></legend>
                {group.items.map(item => (
                  <label key={item.key} className="hx-menu-access-item" title={fixedItemTitle(item)}>
                    <input type="checkbox" checked disabled />
                    <span>{item.label}</span>
                  </label>
                ))}
              </fieldset>
            );
          }
          const count = keys.filter(key => selected.has(key)).length;
          return (
            <fieldset key={group.key} className="hx-menu-access-group">
              <legend>
                <label>
                  <input
                    type="checkbox"
                    checked={count === keys.length}
                    ref={el => { if (el) el.indeterminate = count > 0 && count < keys.length; }}
                    onChange={e => toggleGroup(keys, e.target.checked)}
                  />
                  <span>{group.label}</span>
                  <small>{count}/{keys.length}</small>
                </label>
              </legend>
              {group.items.map(item => (
                <label key={item.key} className="hx-menu-access-item" title={fixedItemTitle(item)}>
                  <input type="checkbox" checked={fixedItem(item) || selected.has(item.key)} disabled={fixedItem(item)} onChange={e => toggle(item.key, e.target.checked)} />
                  <span>{item.label.replace(/\s*↗\s*$/, '')}</span>
                  {item.minTier > Math.max(tier, 1) && <em title="이 등급보다 낮은 구독에서는 일부 데이터가 보이지 않을 수 있습니다.">{item.minTier >= 3 ? 'PRO' : TIER_LABEL[item.minTier]} 이상</em>}
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
      {draft.some(key => ADVERTISER_MENU_CATALOG.some(g => g.items.some(i => i.key === key && i.minTier === 2))) && tier < 2 && (
        <p className="hx-menu-access-note">"INSIGHT 이상" 표시가 있는 메뉴는 열어줘도, 캠페인별 분석 데이터는 서버에서 INSIGHT 이상 구독일 때만 내려줍니다.</p>
      )}
      <p className="hx-menu-access-note">'(유료)' 메뉴는 광고주 계정에 항상 보여요. 구독에 '자동화 사용'이 꺼져 있으면 잠겨 있고, 누르면 유료 플랜 안내가 떠요. 메뉴 이름과 순서는 관리자 메뉴와 같아요.</p>
      {message && <p className="hx-menu-access-message" role="status">{message}</p>}
    </section>
  );
}
