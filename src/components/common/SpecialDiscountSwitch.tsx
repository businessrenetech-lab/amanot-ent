import React from 'react';
import { useLessSpecial } from '../../utils/specialDiscountView';

/**
 * One switch shared by every screen: show money less special (referral)
 * discounts, or before them. On by default.
 */
export const SpecialDiscountSwitch: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [on, setOn] = useLessSpecial();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setOn(!on)}
      title={on ? 'Amounts are shown after special discounts are paid out' : 'Amounts are shown before special discounts'}
      className={`inline-flex items-center gap-2 h-8 px-2.5 rounded-lg text-[12.5px] whitespace-nowrap ${className}`}
      style={{ background: '#fff', border: '1px solid #E6E7EA', color: '#16181D' }}
    >
      <span
        aria-hidden
        className="relative inline-block rounded-full transition-colors"
        style={{ width: 26, height: 15, background: on ? '#4F53C8' : '#D0D3D9' }}
      >
        <span
          className="absolute top-[2px] rounded-full bg-white transition-all"
          style={{ width: 11, height: 11, left: on ? 13 : 2, boxShadow: '0 1px 1px rgba(0,0,0,.15)' }}
        />
      </span>
      Less special discounts
    </button>
  );
};
