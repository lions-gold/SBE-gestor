import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface ScrollableTabItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: number | string;
  badgeVariant?: 'danger' | 'neutral' | 'accent';
  group?: string;
}

interface ScrollableTabsBarProps {
  items: ScrollableTabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
  quickSelectLabel?: string;
  allGroupsLabel?: string;
  showGroupFilter?: boolean;
  showQuickSelect?: boolean;
  rightSlot?: React.ReactNode;
  variant?: 'card' | 'underline';
  className?: string;
}

export const ScrollableTabsBar: React.FC<ScrollableTabsBarProps> = ({
  items,
  activeId,
  onSelect,
  ariaLabel = 'Navegación de secciones',
  quickSelectLabel = 'Ir a sección',
  allGroupsLabel = 'Todas',
  showGroupFilter = false,
  showQuickSelect = false,
  rightSlot,
  variant = 'card',
  className = '',
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<string>('all');

  const groups = useMemo(() => {
    const unique: string[] = [];
    for (const item of items) {
      if (item.group && !unique.includes(item.group)) {
        unique.push(item.group);
      }
    }
    return unique;
  }, [items]);

  const visibleItems = useMemo(() => {
    if (!showGroupFilter || selectedGroup === 'all') return items;
    return items.filter((item) => item.group === selectedGroup);
  }, [items, showGroupFilter, selectedGroup]);

  const updateScrollBounds = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollBounds();
    const el = scrollRef.current;
    if (!el) return;
    const onResize = () => updateScrollBounds();
    window.addEventListener('resize', onResize);
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollBounds) : null;
    observer?.observe(el);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
  }, [updateScrollBounds, visibleItems.length]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const activeBtn = container.querySelector<HTMLButtonElement>(
      `[data-tab-id="${activeId.replace(/"/g, '\\"')}"]`
    );
    if (activeBtn) {
      const btnLeft = activeBtn.offsetLeft;
      const btnRight = btnLeft + activeBtn.offsetWidth;
      const viewLeft = container.scrollLeft;
      const viewRight = viewLeft + container.clientWidth;
      if (btnLeft < viewLeft + 12 || btnRight > viewRight - 12) {
        container.scrollTo({
          left: Math.max(0, btnLeft - container.clientWidth / 2 + activeBtn.offsetWidth / 2),
          behavior: 'smooth',
        });
      }
    }
    const timer = window.setTimeout(updateScrollBounds, 220);
    return () => window.clearTimeout(timer);
  }, [activeId, updateScrollBounds]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(220, Math.floor(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const handleQuickJump = (targetId: string) => {
    if (showGroupFilter && selectedGroup !== 'all') {
      const target = items.find((i) => i.id === targetId);
      if (target && target.group && target.group !== selectedGroup) {
        setSelectedGroup('all');
      }
    }
    onSelect(targetId);
  };

  return (
    <div className={`space-y-2.5 border-b border-cyan-400/15 pb-3 min-w-0 ${className}`}>
      {(showGroupFilter && groups.length > 1) || showQuickSelect ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showGroupFilter && groups.length > 1 && (
            <div className="flex items-center gap-1.5 aurora-scroll-x max-w-full">
              <button
                type="button"
                onClick={() => setSelectedGroup('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedGroup === 'all'
                    ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/45'
                    : 'text-slate-400 hover:text-slate-100 border border-transparent hover:border-white/15'
                }`}
              >
                {allGroupsLabel} ({items.length})
              </button>
              {groups.map((grp) => {
                const count = items.filter((i) => i.group === grp).length;
                const active = selectedGroup === grp;
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setSelectedGroup(grp)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/45'
                        : 'text-slate-400 hover:text-slate-100 border border-transparent hover:border-white/15'
                    }`}
                  >
                    {grp} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {showQuickSelect && (
            <div className="flex items-center gap-2 ml-auto shrink-0">
              <label
                htmlFor={`quick-select-${ariaLabel.replace(/\s+/g, '-').toLowerCase()}`}
                className="text-[11px] text-slate-400 whitespace-nowrap hidden sm:inline"
              >
                {quickSelectLabel}:
              </label>
              <select
                id={`quick-select-${ariaLabel.replace(/\s+/g, '-').toLowerCase()}`}
                value={activeId}
                onChange={(e) => handleQuickJump(e.target.value)}
                className="aurora-input px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold text-cyan-200 max-w-[230px]"
              >
                {groups.length > 1
                  ? groups.map((grp) => (
                      <optgroup key={grp} label={grp} className="bg-[#0B0F1E] text-slate-300">
                        {items
                          .filter((i) => i.group === grp)
                          .map((item) => (
                            <option key={item.id} value={item.id} className="bg-[#0B0F1E] text-slate-100">
                              {item.label}
                            </option>
                          ))}
                      </optgroup>
                    ))
                  : items.map((item) => (
                      <option key={item.id} value={item.id} className="bg-[#0B0F1E] text-slate-100">
                        {item.label}
                      </option>
                    ))}
              </select>
            </div>
          )}
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 min-w-0">
        {(canScrollLeft || canScrollRight) && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            disabled={!canScrollLeft}
            aria-label="Desplazar botones a la izquierda"
            title="Desplazar a la izquierda"
            className="w-9 h-9 min-h-[40px] rounded-xl aurora-btn-secondary flex items-center justify-center shrink-0 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 text-cyan-300" />
          </button>
        )}

        <div
          ref={scrollRef}
          onScroll={updateScrollBounds}
          role="tablist"
          aria-label={ariaLabel}
          className="flex-1 min-w-0 flex items-center gap-2 aurora-scroll-x"
        >
          {visibleItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeId === tab.id;
            const btnClass =
              variant === 'underline'
                ? `px-3.5 sm:px-4 py-2 min-h-[42px] rounded-xl font-medium text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                    active
                      ? 'aurora-btn-primary font-semibold'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#141A33]/70 border border-transparent hover:border-[#22D3EE]/25'
                  }`
                : `px-3.5 sm:px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'aurora-nav-active text-slate-100'
                      : 'aurora-glass-deep text-slate-300 hover:border-cyan-400/45 hover:text-white'
                  }`;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-tab-id={tab.id}
                onClick={() => onSelect(tab.id)}
                className={btnClass}
              >
                {Icon && <Icon className="w-4 h-4 shrink-0" />}
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge !== null && tab.badge !== '' && (
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-[11px] font-mono font-bold rounded-full tabular-nums ${
                      active
                        ? 'bg-[#070B16]/35 text-[#F1F5F9]'
                        : tab.badgeVariant === 'danger'
                          ? 'bg-[#FB7185]/18 text-[#FB7185] border border-[#FB7185]/35'
                          : tab.badgeVariant === 'accent'
                            ? 'bg-cyan-400/18 text-cyan-200 border border-cyan-400/35'
                            : 'bg-[#141A33] text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {(canScrollLeft || canScrollRight) && (
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            disabled={!canScrollRight}
            aria-label="Desplazar botones a la derecha"
            title="Desplazar a la derecha"
            className="w-9 h-9 min-h-[40px] rounded-xl aurora-btn-secondary flex items-center justify-center shrink-0 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 text-cyan-300" />
          </button>
        )}

        {rightSlot && <div className="shrink-0 pl-1">{rightSlot}</div>}
      </div>
    </div>
  );
};
