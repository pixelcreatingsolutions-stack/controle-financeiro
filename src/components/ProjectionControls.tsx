import { Select } from './ui';

export function ProjectionControls({
  horizon,
  setHorizon,
  estimate,
  setEstimate,
}: {
  horizon: number;
  setHorizon: (n: number) => void;
  estimate: boolean;
  setEstimate: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-2">
        <span className="text-slate-600">Horizonte</span>
        <Select className="w-auto" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
          {[3, 6, 12, 24].map((n) => (
            <option key={n} value={n}>{n} meses</option>
          ))}
        </Select>
      </label>
      <label className="flex items-center gap-2" title="Completa os meses sem lançamento com base nos 3 meses anteriores">
        <input type="checkbox" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} />
        <span className="text-slate-600">Estimar meses sem lançamentos</span>
      </label>
    </div>
  );
}
