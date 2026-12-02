export function Sparkline({ values }: { values: number[] }) {
  const width = 120;
  const height = 28;
  if (!values.length) return <svg width={width} height={height} />;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const d = values.map((value, index) => {
    const x = index * step;
    const y = height - (value / max) * (height - 4) - 2;
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  return (
    <svg width={width} height={height}>
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="1.6" />
    </svg>
  );
}
