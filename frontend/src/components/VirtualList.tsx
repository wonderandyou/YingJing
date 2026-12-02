import { useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";

type Props<T> = {
  items: T[];
  itemHeight: number;
  height: number;
  overscan?: number;
  className?: string;
  getKey: (item: T, index: number) => string;
  render: (item: T, index: number) => ReactNode;
};

export function VirtualList<T>({ items, itemHeight, height, overscan = 8, className = "", getKey, render }: Props<T>) {
  const [scrollTop, setScrollTop] = useState(0);
  const { start, end, offset } = useMemo(() => {
    const first = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const visible = Math.ceil(height / itemHeight) + overscan * 2;
    const last = Math.min(items.length, first + visible);
    return { start: first, end: last, offset: first * itemHeight };
  }, [scrollTop, itemHeight, height, overscan, items.length]);
  return (
    <div ref={useRef<HTMLDivElement>(null)} className={`scroll-thin overflow-auto ${className}`} style={{ height }} onScroll={(e: UIEvent<HTMLDivElement>) => setScrollTop(e.currentTarget.scrollTop)}>
      <div style={{ height: items.length * itemHeight, position: "relative" }}>
        <div style={{ transform: `translateY(${offset}px)` }}>
          {items.slice(start, end).map((item, index) => {
            const actual = start + index;
            return <div key={getKey(item, actual)} style={{ height: itemHeight }}>{render(item, actual)}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
