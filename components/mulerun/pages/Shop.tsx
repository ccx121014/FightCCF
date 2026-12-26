import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SHOP_PRODUCTS } from '@/data/shop';
import { useAuthStore } from '@/stores/authStore';
import { useShopStore } from '@/stores/shopStore';
import { buyShopProduct } from '@/services/gameActions';
import { RARITIES } from '@shared/constants';
import type { ShopProduct } from '@shared/types';

export default function Shop() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const purchased = useShopStore((s) => s.purchased);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function buy(product: ShopProduct) {
    if (pendingId) return;
    setPendingId(product.id);
    try {
      const result = await buyShopProduct(product.id);
      showToast(`成功购买 ${result.name}!`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '购买失败，请稍后重试');
    } finally {
      setPendingId(null);
    }
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 1800);
  }

  return (
    <div className="page">
      <h1 className="page-title">商店</h1>
      <p className="page-sub">使用金币、钻石与荣誉点数兑换资源</p>

      <button
        type="button"
        className="panel"
        onClick={() => navigate('/daily')}
        style={{ width: '100%', padding: '11px 14px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', borderColor: 'rgba(56,189,248,0.4)' }}
      >
        <span aria-hidden="true" style={{ fontSize: 18 }}>💎</span>
        <span style={{ flex: 1, fontSize: 12, color: 'var(--text-dim)' }}>
          钻石不够用？每日签到与任务、评级通关、PVP 胜利都能免费领钻石
        </span>
        <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--diamond)', flexShrink: 0 }}>去领取 →</span>
      </button>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {SHOP_PRODUCTS.map((product) => {
          const rarity = RARITIES[product.rarity];
          const bought = purchased[product.id] ?? 0;
          const soldOut = product.limitPerUser ? bought >= product.limitPerUser : false;

          let priceLabel = '';
          if (product.costDiamond > 0) priceLabel = `💎 ${Math.round(product.costDiamond * (1 - (product.discount ?? 0)))}`;
          else if (product.costGold > 0) priceLabel = `🪙 ${Math.round(product.costGold * (1 - (product.discount ?? 0)))}`;
          else if (product.costHonor) priceLabel = `🎖️ ${product.costHonor}`;

          return (
            <div key={product.id} className="card" style={{ padding: 14, textAlign: 'center', position: 'relative' }}>
              {product.discount && (
                <span style={{ position: 'absolute', top: 8, right: 8, fontSize: 10, fontWeight: 900, background: '#f43f5e', color: '#fff', padding: '2px 6px', borderRadius: 6 }}>
                  -{Math.round(product.discount * 100)}%
                </span>
              )}
              <div
                style={{
                  width: 54,
                  height: 54,
                  margin: '0 auto 10px',
                  borderRadius: 14,
                  display: 'grid',
                  placeItems: 'center',
                  background: `linear-gradient(135deg, ${product.iconColor}, ${product.iconColor}66)`,
                  fontSize: 24,
                  boxShadow: `0 0 14px ${product.iconColor}66`,
                }}
              >
                {iconFor(product.type)}
              </div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{product.name}</div>
              <div style={{ fontSize: 11, color: 'var(--text-dim)', margin: '3px 0 8px', minHeight: 30 }}>{product.description}</div>
              <div style={{ fontSize: 10, color: rarity.color, fontWeight: 700, marginBottom: 8 }}>{rarity.name}</div>
              <button
                className="btn btn-primary"
                style={{ width: '100%', height: 36, fontSize: 13 }}
                disabled={soldOut || pendingId === product.id}
                onClick={() => void buy(product)}
              >
                {soldOut ? '已售罄' : pendingId === product.id ? '购买中...' : priceLabel}
              </button>
              {product.limitPerUser && (
                <div style={{ fontSize: 10, color: 'var(--text-mute)', marginTop: 4 }}>
                  限购 {bought}/{product.limitPerUser}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 90,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 200,
            padding: '10px 20px',
            borderRadius: 999,
            background: 'var(--bg-elev)',
            border: '1px solid var(--accent)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 14,
            boxShadow: 'var(--shadow)',
            animation: 'fadeInUp 0.25s ease',
          }}
        >
          {toast}
        </div>
      )}

      <div style={{ marginTop: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-mute)' }}>
        持有：🪙 {user?.currency.gold} · 💎 {user?.currency.diamond} · 🎖️ {user?.currency.honorPoints}
      </div>
    </div>
  );
}

function iconFor(type: string): string {
  switch (type) {
    case 'consumable': return '🧪';
    case 'currency_pack': return '💰';
    case 'character_shard': return '🧩';
    case 'boost': return '⚡';
    case 'skin': return '🎨';
    default: return '📦';
  }
}
