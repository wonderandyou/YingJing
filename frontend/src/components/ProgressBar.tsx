export function ProgressBar({ value, running = false }: { value: number; running?: boolean }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className={`progress ${running ? "running" : ""}`} role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: "100%", transform: `scaleX(${clamped / 100})` }} />
    </div>
  );
}
